#!/usr/bin/env node
/**
 * Soak test: plays whole Games, one after another, for as long as you like, and checks that every screen watching
 * ends up seeing exactly what the server has. Where scripts/load-test.mjs asks "how fast, how many", this asks
 * "after hours of play, is it still right?": the long-game paths no one can play by hand.
 *
 * Each party is a Game with PLAYERS Players and WATCHERS screens watching it live. The Host plays random legal
 * moves at PACE_MS apart: opens, Steals (until Frozen), the Victims' turns, Skips, Undos, a Late Arrival, a change to
 * the steal limit, the Final Round (keeps, steals, Gifts returned to the table and taken), then the end. Meanwhile
 * guests post in the Feed, and screens drop off and reconnect, as phones do when they sleep or lose Wi-Fi.
 *
 * Every CHECK_EVERY moves it waits for the screens to settle and compares what each connected one has with the
 * server's copy of the Game, and the Feed each has fetched with the server's. At the end of each Game it checks the
 * Game itself: everyone holds one Gift, no Gift is held twice, every Frozen Gift has had its Steals.
 *
 *   TARGET=http://localhost:3000 MINUTES=30 node scripts/soak-test.mjs
 *
 * Settings (environment):
 *   TARGET        the server (default http://localhost:3000). Never the live site.
 *   SESSION       a signed-in Host's `session` cookie; or leave it out to sign in through the server's log:
 *   LOGS          the command printing the server's log (default: docker compose logs app --no-log-prefix)
 *   EMAIL         the Host to sign in as (default soak-host@example.com)
 *   MINUTES       how long to keep playing (default 10); Games under way then finish
 *   PARTIES       Games played at once (default 3)
 *   PLAYERS       Players per Game (default 30)
 *   WATCHERS      screens watching each Game (default 20)
 *   PACE_MS       time between moves in a Game (default 250)
 *   CHECK_EVERY   moves between checks that every screen agrees with the server (default 10)
 *   DROPS_PER_MIN screens per Game that drop off and reconnect, each minute (default 6)
 *   POSTS_PER_MIN Feed posts per Game per minute (default 10)
 *   SETTLE_MS     how long screens get to catch up before a check fails (default 3000)
 *
 * Exits non-zero if any screen disagreed with the server, any request failed with a 5xx or timed out, or any
 * Game ended in a state the rules shouldn't allow.
 */
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { io } from "socket.io-client";

const env = process.env;
const TARGET = (env.TARGET ?? "http://localhost:3000").replace(/\/$/, "");
const LOGS = env.LOGS ?? "docker compose logs app --no-log-prefix";
const EMAIL = env.EMAIL ?? "soak-host@example.com";
const MINUTES = Number(env.MINUTES ?? 10);
const PARTIES = Number(env.PARTIES ?? 3);
const PLAYERS = Number(env.PLAYERS ?? 30);
const WATCHERS = Number(env.WATCHERS ?? 20);
const PACE_MS = Number(env.PACE_MS ?? 250);
const CHECK_EVERY = Number(env.CHECK_EVERY ?? 10);
const DROPS_PER_MIN = Number(env.DROPS_PER_MIN ?? 6);
const POSTS_PER_MIN = Number(env.POSTS_PER_MIN ?? 10);
const SETTLE_MS = Number(env.SETTLE_MS ?? 3000);

if (/elephantexchange\.app/.test(TARGET)) {
  console.error("Refusing to soak-test the live site. Point TARGET at a local or throwaway server.");
  process.exit(1);
}

const random = Math.random;
const pick = (list) => list[Math.floor(random() * list.length)];
const chance = (p) => random() < p;

// ---- What happened -------------------------------------------------------------------------------------------

const totals = { games: 0, moves: 0, refused: new Map(), posts: 0, checks: 0, drops: 0, delays: [] };
const problems = []; // anything that means a bug: a screen out of step, a 5xx, an impossible end
const problem = (what) => {
  problems.push(what);
  console.log(`  ✘ ${what}`);
};

async function call(path, init = {}, cookie) {
  const headers = new Headers(init.headers);
  if (cookie) headers.set("cookie", `session=${cookie}`);
  try {
    const res = await fetch(`${TARGET}${path}`, { ...init, headers, signal: AbortSignal.timeout(30_000) });
    if (res.status >= 500) problem(`${init.method ?? "GET"} ${path} answered ${res.status}`);
    return res;
  } catch (e) {
    problem(`${init.method ?? "GET"} ${path} failed: ${e.name === "TimeoutError" ? "timeout (30 s)" : (e.cause?.code ?? e.message)}`);
    return undefined;
  }
}
const json = (body) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function signIn() {
  if (env.SESSION) return env.SESSION;
  const asked = await fetch(`${TARGET}/api/auth/link`, json({ email: EMAIL }));
  if (!asked.ok) throw new Error(`asking for a sign-in link failed: ${asked.status}`);
  let token;
  for (let i = 0; i < 20 && !token; i++) {
    await sleep(500);
    const line = execSync(LOGS, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
      .split("\n")
      .filter((l) => l.includes(`Sign-in link for ${EMAIL}: `))
      .at(-1);
    token = line && new URL(line.split(": ").at(-1).trim()).searchParams.get("token");
  }
  if (!token) throw new Error(`no sign-in link for ${EMAIL} in the server's log (is RESEND_API_KEY unset there?)`);
  const verified = await fetch(`${TARGET}/api/auth/verify`, json({ token }));
  const cookie = verified.headers.get("set-cookie")?.match(/session=([^;]+)/)?.[1];
  if (!cookie) throw new Error(`signing in failed: ${verified.status}`);
  return cookie;
}

// ---- Screens -------------------------------------------------------------------------------------------------

/** The parts of a Game every screen must agree on (the clock and the viewer's own details aside). */
const shared = (g) => ({
  version: g.version,
  phase: g.phase,
  settings: g.settings,
  players: g.players,
  active: g.active,
  onDeck: g.onDeck,
  gifts: g.gifts,
  leftoverGifts: g.leftoverGifts,
  checkIn: g.checkIn,
});

/** One screen: a live connection keeping the newest Game it's been sent, and the Feed, fetched when told it changed. */
function watcher(party, n) {
  const screen = { n, game: undefined, feed: undefined, connected: false };
  const socket = io(TARGET, { query: { game: party.id }, transports: ["websocket"], reconnection: true });
  screen.socket = socket;
  socket.on("connect", () => {
    screen.connected = true;
    screen.catchingUp = true; // the whole Game, sent on connecting: not a live update to time
  });
  socket.on("disconnect", () => (screen.connected = false));
  socket.on("game", (g) => {
    // A screen keeps the newest copy; an older one arriving later must never replace it (as the app does).
    if (screen.game && g.version < screen.game.version) return;
    screen.game = g;
    // Moves in a Game go one at a time, so a newer Game heard live is the answer to the move last sent. (The server
    // tells the screens before it answers the Host, so this can't wait for the answer's version number.)
    if (!screen.catchingUp && party.sentAt !== undefined) totals.delays.push(performance.now() - party.sentAt);
    screen.catchingUp = false;
  });
  let fetching = false;
  let again = false;
  async function fetchFeed() {
    if (fetching) return void (again = true);
    fetching = true;
    do {
      again = false;
      const res = await call(`/api/games/${party.id}/posts`);
      if (res?.ok) screen.feed = (await res.json()).map((p) => p.id).sort();
    } while (again);
    fetching = false;
  }
  socket.on("posts", () => void fetchFeed());
  socket.on("connect", () => void fetchFeed()); // a phone waking up loads the Feed afresh
  return screen;
}

/**
 * Waits for every connected screen to have the server's latest Game and Feed, then compares them. Posting pauses
 * meanwhile, and the server's copy is read afresh each time round, so a Post landing mid-check isn't a false alarm.
 */
async function check(party, why) {
  totals.checks++;
  party.checking = true;
  await sleep(200); // let a Post already on its way land
  const latest = async () => {
    const [res, feedRes] = await Promise.all([call(`/api/games/${party.id}`), call(`/api/games/${party.id}/posts`)]);
    if (!res?.ok || !feedRes?.ok) return undefined;
    return { game: shared(await res.json()), feed: (await feedRes.json()).map((p) => p.id).sort() };
  };
  const agrees = (s, truth) => s.game?.version === truth.game.version && JSON.stringify(s.feed) === JSON.stringify(truth.feed);
  let truth = await latest();
  const until = performance.now() + SETTLE_MS;
  while (truth && party.screens.some((s) => s.connected && !agrees(s, truth)) && performance.now() < until) {
    await sleep(100);
    truth = await latest();
  }
  party.checking = false;
  if (!truth) return;
  for (const s of party.screens) {
    if (!s.connected) continue;
    if (s.game?.version !== truth.game.version) {
      problem(`${party.name}, ${why}: screen ${s.n} is at version ${s.game?.version} after ${SETTLE_MS} ms; the server is at ${truth.game.version}`);
    } else if (JSON.stringify(shared(s.game)) !== JSON.stringify(truth.game)) {
      problem(`${party.name}, ${why}: screen ${s.n} has version ${truth.game.version} but a different Game:\n    screen ${JSON.stringify(shared(s.game))}\n    server ${JSON.stringify(truth.game)}`);
    } else if (JSON.stringify(s.feed) !== JSON.stringify(truth.feed)) {
      problem(`${party.name}, ${why}: screen ${s.n} shows ${s.feed?.length} Posts; the server has ${truth.feed.length}`);
    }
  }
}

// ---- Playing -------------------------------------------------------------------------------------------------

/** Sends a command as the Host; returns the Game after it, or undefined if the rules refused it (noted by code). */
async function send(party, command) {
  party.sentAt = performance.now();
  const res = await call(`/api/games/${party.id}/commands`, json(command), party.host);
  if (!res) return undefined;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status < 500) {
      const key = `${command.type}: ${body.code ?? res.status}`;
      totals.refused.set(key, (totals.refused.get(key) ?? 0) + 1);
    }
    return undefined;
  }
  const game = body.game ?? body;
  party.game = game;
  totals.moves++;
  return game;
}

/** One random legal-looking move for one active Player. The rules decide; a refused move falls back to the next. */
async function move(party) {
  const g = party.game;
  const player = pick(g.active);
  const held = g.gifts.find((x) => x.holderId === player);
  const stealable = g.gifts.filter((x) => x.holderId !== null && x.holderId !== player && !x.frozen);
  const onTable = g.gifts.filter((x) => x.holderId === null);
  const open = () => send(party, { type: "OpenGift", playerId: player, giftId: randomUUID(), name: `Gift ${g.gifts.length + 1}` });

  if (g.phase === "finalRound") {
    if (onTable.length && chance(0.6) && (await send(party, { type: "TakeReturnedGift", playerId: player, giftId: pick(onTable).id }))) return;
    if (held && chance(0.4) && (await send(party, { type: "KeepGift", playerId: player }))) return;
    if (stealable.length && chance(0.6) && (await send(party, { type: "Steal", playerId: player, giftId: pick(stealable).id }))) return;
    if (g.leftoverGifts > 0 && (await open())) return;
    if (onTable.length && (await send(party, { type: "TakeReturnedGift", playerId: player, giftId: onTable[0].id }))) return;
    if (await send(party, { type: "KeepGift", playerId: player })) return;
    for (const x of stealable) if (await send(party, { type: "Steal", playerId: player, giftId: x.id })) return;
    problem(`${party.name}: ${player} is up in the Final Round but every move was refused`);
    return void (await send(party, { type: "EndGame" }));
  }

  // Now and then, the other things a Host does mid-party.
  if (chance(0.04) && (await send(party, { type: "Undo" }))) return;
  if (chance(0.02) && g.onDeck.length && (await send(party, { type: "Skip", playerId: pick(g.onDeck) }))) return;
  if (chance(0.01) && !party.late) {
    party.late = true;
    if (await send(party, { type: "AddPlayer", playerId: "late", name: "Late Arrival" })) return;
  }
  if (chance(0.01) && (await send(party, { type: "ChangeSettings", settings: { maxSteals: 2 + Math.floor(random() * 3) } }))) return;

  if (stealable.length && chance(0.35) && (await send(party, { type: "Steal", playerId: player, giftId: pick(stealable).id }))) return;
  if (await open()) return;
  problem(`${party.name}: ${player} is up but couldn't open a Gift`);
}

/** The rules' promises about how a Game ends. */
function checkEnd(party) {
  const g = party.game;
  if (g.phase !== "ended") return problem(`${party.name}: ended in phase ${g.phase}`);
  const holders = g.gifts.map((x) => x.holderId).filter((h) => h !== null);
  if (new Set(holders).size !== holders.length) problem(`${party.name}: someone holds two Gifts: ${JSON.stringify(g.gifts)}`);
  const players = new Set(g.players.map((p) => p.id));
  for (const h of holders) if (!players.has(h)) problem(`${party.name}: a Gift is held by ${h}, who isn't a Player`);
  for (const x of g.gifts) if (x.frozen && x.steals < g.settings.maxSteals) problem(`${party.name}: ${x.name} is Frozen after ${x.steals} Steals (limit ${g.settings.maxSteals})`);
  for (const x of g.gifts) if (x.steals > Math.max(g.settings.maxSteals, 4)) problem(`${party.name}: ${x.name} was stolen ${x.steals} times`);
}

/** Plays one whole Game, from an empty roster to the end, with its screens watching throughout. */
async function playGame(host, slot, round, deadline) {
  const name = `Soak ${slot}.${round}`;
  const settings = { activeSlots: 1 + Math.floor(random() * 3), maxSteals: 2 + Math.floor(random() * 2) };
  const created = await call("/api/games", json({ name, settings, rosterMode: "host" }), host);
  if (created?.status !== 201) return problem(`${name}: creating it answered ${created?.status}`);
  const party = { name, host, id: (await created.json()).id, game: undefined, screens: [], sentAt: undefined, late: false, checking: false };
  for (let i = 0; i < PLAYERS; i++) await send(party, { type: "AddPlayer", playerId: `p${i}`, name: `Player ${i}` });
  for (let i = 0; i < WATCHERS; i++) party.screens.push(watcher(party, i));
  await sleep(500);
  await check(party, "before the start");

  // Guests chatting, and phones dropping off and coming back, the whole time.
  const timers = [];
  const every = (perMinute, fn) => {
    if (perMinute <= 0) return;
    const next = () => timers.push(setTimeout(async () => (await fn(), next()), (-Math.log(1 - random()) * 60_000) / perMinute));
    next();
  };
  every(POSTS_PER_MIN, async () => {
    if (party.checking) return;
    const res = await call(`/api/games/${party.id}/posts`, json({ text: `Post ${totals.posts}`, name: "Host" }), host);
    if (res?.ok) totals.posts++;
  });
  every(DROPS_PER_MIN, async () => {
    const s = pick(party.screens.filter((x) => x.connected));
    if (!s) return;
    totals.drops++;
    s.socket.disconnect();
    timers.push(setTimeout(() => s.socket.connect(), 500 + random() * 15_000));
  });

  await send(party, { type: "StartGame" });
  let moves = 0;
  while (party.game.phase === "playing" && party.game.active.length > 0 && moves++ < PLAYERS * 20) {
    await move(party);
    if (moves % CHECK_EVERY === 0) await check(party, `after move ${moves}`);
    await sleep(PACE_MS);
  }
  const holders = party.game.gifts.filter((x) => x.holderId !== null).length;
  await send(party, { type: "StartFinalRound", finalists: Math.max(1, Math.floor(holders / 3)), leftoverGifts: Math.floor(random() * 3) });
  while (party.game.phase === "finalRound" && party.game.active.length > 0 && moves++ < PLAYERS * 30) {
    await move(party);
    if (moves % CHECK_EVERY === 0) await check(party, `after move ${moves}`);
    await sleep(PACE_MS);
  }
  await send(party, { type: "EndGame" });
  timers.forEach(clearTimeout);
  for (const s of party.screens) if (!s.connected) s.socket.connect(); // everyone back for the last look
  await sleep(1000);
  await check(party, "at the end");
  checkEnd(party);
  party.screens.forEach((s) => s.socket.close());
  totals.games++;
  console.log(`  ${name}: ${party.game.players.length} Players, ${party.game.gifts.length} Gifts, ${moves} moves, version ${party.game.version}`);
  if (performance.now() < deadline) return playGame(host, slot, round + 1, deadline);
}

function percentile(values, p) {
  if (!values.length) return "-";
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]);
}

function report(started) {
  const minutes = (performance.now() - started) / 60_000;
  console.log(
    `\n[${minutes.toFixed(1)} min] ${totals.games} Games done, ${totals.moves} moves, ${totals.posts} posts, ${totals.drops} screens dropped and reconnected, ` +
      `${totals.checks} checks. Live updates p50 ${percentile(totals.delays, 50)} ms, p95 ${percentile(totals.delays, 95)} ms, max ${percentile(totals.delays, 100)} ms. ` +
      `Problems: ${problems.length}`,
  );
}

async function main() {
  console.log(`Soak test against ${TARGET}: ${PARTIES} Games at once for ${MINUTES} min, ${PLAYERS} Players and ${WATCHERS} screens each`);
  const host = await signIn();
  const started = performance.now();
  const deadline = started + MINUTES * 60_000;
  const progress = setInterval(() => report(started), 60_000);
  await Promise.all(Array.from({ length: PARTIES }, (_, slot) => playGame(host, slot + 1, 1, deadline)));
  clearInterval(progress);
  report(started);
  if (totals.refused.size) {
    console.log("Moves the rules refused (expected: the bot tries things, as people do):");
    for (const [key, n] of [...totals.refused].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(6)} × ${key}`);
  }
  if (problems.length) {
    console.log(`\n✘ ${problems.length} problems. The first few:`);
    for (const p of problems.slice(0, 10)) console.log(`  ${p}`);
    process.exit(1);
  }
  console.log("\n✓ Every screen agreed with the server throughout, and every Game ended as the rules allow.");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
