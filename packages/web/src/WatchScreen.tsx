import medallion from "./assets/medallion.webp";
import { pitchOf } from "./Pitch.js";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useParams } from "react-router";
import { renderSVG } from "uqr";
import type { GameView, Post, ScreenMode } from "./api.js";
import { useApi } from "./ApiContext.js";
import { Countdown, useServerTime } from "./Countdown.js";
import { playConfirm, playFrozen, playReveal, playTimesUp, playTurn, unlock } from "./chimes.js";
import { Highlights } from "./Highlights.js";
import { PostPhoto, QuoteCard, Reactions, useFeed } from "./Feed.js";
import { ThemeLogo, useTheme } from "./theme.js";
import { useLiveGame } from "./useLiveGame.js";
import { Reconnecting } from "./Reconnecting.js";
import { deckLine } from "./onDeck.js";

/** For a projector or TV at the party, laid out as v1's scoreboard: who's up, the Gifts, and how to join. It only watches. */
export function WatchScreen() {
  const { id = "" } = useParams();
  const [game, , feedChanges, , connection] = useLiveGame(id);
  const [posts] = useFeed(id, feedChanges);
  const [size, setSize] = useScreenSize();
  useTheme(game && game !== "loading" ? game.theme : undefined);

  if (game === "loading") return <p className="muted">Loading…</p>;
  if (!game) return <p className="error">There's no Game at this link. Check it with your Host.</p>;

  const players = game.players.length;
  // Who's up, the timers and who's next, on every view while the Game is on: the Host may leave the Rules or the
  // Catalog up through a Turn or two.
  const live = (game.phase === "playing" || game.phase === "finalRound") && game.screen !== "highlights";

  return (
    <div className="screen" style={{ "--screen-scale": size } as CSSProperties}>
      <Reconnecting connection={connection} corner />
      <div className="tv-controls">
        <TvSound game={game} />
        <TvSize size={size} setSize={setSize} />
      </div>
      <header className="screen-banner" role="banner">
        {/* An Organization's own logo where it has one; otherwise the app's badge. */}
        {game.theme.logoUrl ? <ThemeLogo theme={game.theme} className="screen-logo" /> : <img className="screen-medallion" src={medallion} width={640} height={640} alt="" />}
        <h2>{game.name}</h2>
        {game.tagline && <p className="screen-tagline">{game.tagline}</p>}
      </header>
      {live && <TurnStrip game={game} />}
      {game.screen === "rules" ? (
        <Rules game={game} />
      ) : game.screen === "qr" ? (
        <Join gameId={game.id} keyword={game.keyword} big waiting={game.phase === "setup" ? waitingLine(game) : undefined} />
      ) : game.screen === "catalog" ? (
        <Catalog game={game} posts={posts} />
      ) : game.screen === "highlights" ? (
        <Highlights game={game} posts={posts} />
      ) : (
        <div className="screen-body">
          <div className="screen-main">
            {game.phase === "ended" ? (
              <EndOfGame game={game} posts={posts} />
            ) : game.phase === "setup" ? (
              <section className="card now">
                <p className="big">{checkingIn(game) ? "Check in on your phone" : "Waiting for the Host to start"}</p>
                <p className="muted">
                  {checkingIn(game) ? `${players - game.checkIn.waiting.length} of ${players} checked in so far` : `${players} ${players === 1 ? "player" : "players"} so far`}
                </p>
              </section>
            ) : null}
            <MoveAndBoard game={game} posts={posts} />
          </div>
          <aside className="screen-side">
            <LatestPosts game={game} posts={posts} />
            <Join gameId={game.id} keyword={game.keyword} />
          </aside>
        </div>
      )}
    </div>
  );
}

const SOUND_KEY = "ee-tv-sound";

/**
 * Optional chimes for a big screen in a banquet hall: off unless the Host turns them on here (remembered on this
 * screen). Only for what happens while the screen is up: never as the page opens, and never for an Undo.
 */
function TvSound({ game }: { game: GameView }) {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(SOUND_KEY) === "on";
    } catch {
      return false;
    }
  });
  const sounding = useRef(on);
  sounding.current = on;
  const play = (chime: () => void) => {
    if (sounding.current) chime();
  };

  // Left on from before: browsers start sound only after a tap or click, so wake it on the first one.
  useEffect(() => {
    if (!on) return;
    const wake = () => unlock();
    document.addEventListener("pointerdown", wake, { once: true });
    return () => document.removeEventListener("pointerdown", wake);
  }, [on]);

  // A Gift just Frozen, the next Player up, or the vote revealed: from one copy of the Game to the next.
  const before = useRef(game);
  useEffect(() => {
    const was = before.current;
    before.current = game;
    if (game === was) return;
    // The vote is kept beside the Game's log, so its reveal doesn't move the Game's version on.
    if (game.vote.status === "closed" && was.vote.status === "open") play(playReveal);
    if (game.version <= was.version) return;
    // An Undo takes a Pick back (and calls back whoever made it): nothing to celebrate.
    if (game.picks < was.picks) return;
    const pick = game.lastPick;
    const frozen = pick !== null && game.picks > was.picks && pick.kind === "steal" && game.gifts.some((g) => g.id === pick.giftId && g.frozen);
    if (frozen) play(playFrozen);
    else if (game.active.some((id) => !was.active.includes(id))) play(playTurn);
  }, [game]);

  // Time's up: once a turn, as its countdown crosses zero while the screen watches (not if it was up already).
  const serverNow = useServerTime(game.clock.now);
  const left = useRef(new Map<string, number>());
  const timing = game.clock.turnSeconds > 0 && (game.phase === "playing" || game.phase === "finalRound");
  useEffect(() => {
    if (!timing) return;
    const check = () => {
      const seen = new Map<string, number>();
      for (const playerId of game.active) {
        const startedAt = game.clock.startedAt[playerId];
        if (startedAt === undefined) continue;
        const turn = `${playerId}:${startedAt}`;
        const now = game.clock.turnSeconds - Math.floor(Math.max(0, serverNow() - startedAt) / 1000);
        const earlier = left.current.get(turn);
        if (earlier !== undefined && earlier > 0 && now <= 0) play(playTimesUp);
        seen.set(turn, now);
      }
      left.current = seen;
    };
    check();
    const ticking = setInterval(check, 250);
    return () => clearInterval(ticking);
  }, [game, timing]);

  return (
    <button
      type="button"
      className="tv-sound"
      aria-pressed={on}
      onClick={() => {
        const next = !on;
        setOn(next);
        try {
          localStorage.setItem(SOUND_KEY, next ? "on" : "off");
        } catch {
          // Not remembered on this screen, but still on for now.
        }
        if (next && unlock()) playConfirm();
      }}
    >
      {on ? "🔊 Sound on" : "🔇 Sound off"}
    </button>
  );
}

/** A name longer than this gets a smaller size in the strip, and is cut short with "…" if it still doesn't fit. */
const LONG_NAME = 22;

/**
 * Who's up (with their timers), who's On Deck, and the heads-up after them, in one slim strip under the banner on
 * every view, so the room always knows who's next whatever the screen shows.
 */
function TurnStrip({ game }: { game: GameView }) {
  const nameOf = (playerId: string) => game.players.find((p) => p.id === playerId)?.name ?? "?";
  const { next, later } = deckLine(game);
  const names = (ids: string[], timers = false) =>
    ids.length === 0 ? (
      <li className="strip-name">—</li>
    ) : (
      ids.map((playerId) => {
        const name = nameOf(playerId);
        return (
          <li key={playerId}>
            <span className="strip-name" title={name} data-long={name.length > LONG_NAME ? "" : undefined}>
              {name}
            </span>
            {timers && <Countdown game={game} playerId={playerId} name={name} />}
          </li>
        );
      })
    );
  return (
    <section className="card turn-strip" aria-label="Who's up" aria-live="polite">
      {game.phase === "finalRound" && <h2 className="strip-final">Final Round</h2>}
      <div className="strip-group strip-now">
        <p className="label">Up now</p>
        <ul className="strip-names">{names(game.active, true)}</ul>
      </div>
      <div className="strip-group strip-deck">
        <p className="label">On deck</p>
        <ul className="strip-names">{names(next)}</ul>
      </div>
      {later.length > 0 && (
        <div className="strip-group strip-later">
          <p className="label">Then</p>
          <ul className="strip-names">{names(later)}</ul>
        </div>
      )}
    </section>
  );
}

const SIZE_KEY = "ee-tv-size";
/** The text size steps for the big screen, as a multiple of the default; remembered on this screen. */
export const SCREEN_SIZES = [0.7, 0.8, 0.9, 1, 1.15, 1.3, 1.5] as const;

/** The scoreboard's text size on this screen: rooms, screens and eyes differ, so the Host can turn it up or down. */
function useScreenSize(): [number, (size: number) => void] {
  const [size, setSize] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(SIZE_KEY));
      return (SCREEN_SIZES as readonly number[]).includes(saved) ? saved : 1;
    } catch {
      return 1;
    }
  });
  const set = (next: number) => {
    setSize(next);
    try {
      localStorage.setItem(SIZE_KEY, String(next));
    } catch {
      // Not remembered on this screen, but still this size for now.
    }
  };
  return [size, set];
}

/** Smaller and larger text, beside the Sound switch: quiet until used, like it. */
function TvSize({ size, setSize }: { size: number; setSize: (size: number) => void }) {
  const at = SCREEN_SIZES.indexOf(size as (typeof SCREEN_SIZES)[number]);
  const step = (by: number) => setSize(SCREEN_SIZES[Math.min(SCREEN_SIZES.length - 1, Math.max(0, at + by))]!);
  return (
    <div role="group" aria-label="Text size" className="tv-size">
      <button type="button" aria-label="Smaller text" disabled={at <= 0} onClick={() => step(-1)}>
        A−
      </button>
      <span aria-live="polite">{Math.round(size * 100)}%</span>
      <button type="button" aria-label="Larger text" disabled={at >= SCREEN_SIZES.length - 1} onClick={() => step(1)}>
        A+
      </button>
    </div>
  );
}

type Gift = GameView["gifts"][number];
type LastPick = NonNullable<GameView["lastPick"]>;

/** How long "What just happened" stays up on the big screen. */
export const LAST_MOVE_MS = 6000;

/**
 * "What just happened", in a line to read from the back of a noisy room, in the Gift's and Players' names as they are
 * now (so a Gift opened without a name is named here as soon as the Host names it).
 */
export function lastMoveLine(game: Pick<GameView, "players" | "gifts" | "settings">, pick: LastPick): string {
  const nameOf = (playerId: string) => game.players.find((p) => p.id === playerId)?.name ?? "Someone";
  const gift = game.gifts.find((g) => g.id === pick.giftId);
  const giftName = gift?.name ?? "a gift";
  switch (pick.kind) {
    case "open":
      return gift?.named ? `🎁 ${nameOf(pick.playerId)} opened ${giftName}` : `🎁 ${nameOf(pick.playerId)} opened a gift`;
    case "steal":
      if (gift?.frozen) return `❄️ ${giftName} is FROZEN with ${nameOf(pick.playerId)}!`;
      return `😈 ${nameOf(pick.playerId)} stole ${giftName} from ${nameOf(pick.fromPlayerId)} (${gift?.steals ?? 0}/${game.settings.maxSteals} steals)`;
    case "takeReturned":
      return `🎁 ${nameOf(pick.playerId)} took ${giftName} from the table`;
  }
}

/** Whether the Game still shows this Pick: an Undo takes the Gift back from whoever made it (or away altogether). */
function stillStands(game: GameView, pick: LastPick): boolean {
  return game.gifts.some((g) => g.id === pick.giftId && g.holderId === pick.playerId);
}

const pickKey = (pick: GameView["lastPick"]) => (pick ? `${pick.kind}:${pick.playerId}:${pick.giftId}` : "");

/**
 * The Pick to call out for a few seconds after it's made: the board re-sorts, and from the back of the room it's easy
 * to miss what just moved. Never for Picks made before the screen was opened; gone at once on an Undo. Null when
 * there's nothing to call out.
 */
function useLastMove(game: GameView): LastPick | null {
  const [shown, setShown] = useState<LastPick | null>(null);
  const seen = useRef({ key: pickKey(game.lastPick), version: game.version });
  const live = game.phase === "playing" || game.phase === "finalRound";

  useEffect(() => {
    const key = pickKey(game.lastPick);
    const before = seen.current;
    seen.current = { key, version: game.version };
    if (game.version <= before.version || key === before.key) return;
    // A new Pick replaces the one shown; with none to undo (an Undo, or a Skip after it), what's shown stays only if it still stands.
    if (game.lastPick) setShown(game.lastPick);
    else setShown((current) => (current && stillStands(game, current) ? current : null));
  }, [game]);

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), LAST_MOVE_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  return shown && live ? shown : null;
}

/** What just happened, and the Gift Board with that Pick's Gift lit up for as long as the callout is up. */
function MoveAndBoard({ game, posts }: { game: GameView; posts: Post[] }) {
  const shown = useLastMove(game);
  return (
    <>
      {shown && <LastMove game={game} shown={shown} />}
      {game.gifts.length > 0 && !(game.phase === "ended" && showsVote(game)) && <GiftBoard game={game} posts={posts} spotlightGiftId={shown?.giftId ?? null} />}
    </>
  );
}

/** A callout above the Gift Board: the Pick just made, in a line to read from the back of the room. */
function LastMove({ game, shown }: { game: GameView; shown: LastPick }) {
  return (
    <section className="card last-move" role="status" aria-label="What just happened">
      <p>{lastMoveLine(game, shown)}</p>
    </section>
  );
}

const screenModes: { mode: ScreenMode; label: string }[] = [
  { mode: "gifts", label: "Gifts" },
  { mode: "rules", label: "Rules" },
  { mode: "qr", label: "QR code" },
  { mode: "catalog", label: "Catalog" },
  { mode: "highlights", label: "✨ Highlights" },
];

/**
 * For the Host's console: what the big screen shows, as v1's menu bar had it. The pressed button follows the Game, so a
 * Co-host's switch shows here too.
 */
export function ScreenSwitch({ game }: { game: GameView }) {
  const api = useApi();
  return (
    <div role="group" aria-label="Scoreboard shows" className="screen-switch">
      <span className="screen-switch-label">Scoreboard shows</span>
      {/* The night's highlights, once there's a night to look back on (or if a Co-host already put them up). */}
      {screenModes.filter(({ mode }) => mode !== "highlights" || game.phase === "ended" || game.screen === "highlights").map(({ mode, label }) => (
        <button key={mode} className="toggle" aria-pressed={game.screen === mode} onClick={() => void api.setScreen(game.id, mode)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** The house rules, read out to the room before the first name is called; the Steal limit is this Game's own. */
function Rules({ game }: { game: GameView }) {
  const { maxSteals } = game.settings;
  return (
    <section className="card rules" aria-label="How it works">
      <h2>How it works</h2>
      <ul>
        <li>
          <span aria-hidden="true">🎲</span> Names are drawn at random, so nobody knows when they're up. Watch for yours under On deck.
        </li>
        <li>
          <span aria-hidden="true">🎁</span> When you're called, open a new Gift or steal one that's already open.
        </li>
        <li>
          <span aria-hidden="true">😈</span> If your Gift is stolen, you go next: open a new one or steal another.
        </li>
        <li>
          <span aria-hidden="true">🚫</span> No take-backs: you can't steal straight back the Gift just taken from you.
        </li>
        <li>
          <span aria-hidden="true">❄</span>{" "}
          {maxSteals === 0
            ? "No steals in this Game: everyone opens a new Gift."
            : `A Gift is Frozen after ${maxSteals} ${maxSteals === 1 ? "steal" : "steals"}, and its holder keeps it.`}
        </li>
        <li>
          <span aria-hidden="true">🏁</span> At the end, the first few called may get one last chance to steal.
        </li>
        <li>
          <span aria-hidden="true">📱</span> Follow along on your phone: Star the Gifts you want, and post photos of what you open.
        </li>
      </ul>
    </section>
  );
}

/** Every Gift as a card with its Photo, holder and Steals; those with a Photo first. Scrolls itself like the board. */
function Catalog({ game, posts }: { game: GameView; posts: Post[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  useAutoScroll(scroller);
  const photoOf = (giftId: string) => posts.find((p) => p.giftId === giftId && p.status === "visible" && p.photo);
  const holderName = (id: string | null) => (id === null ? "On the table" : (game.players.find((p) => p.id === id)?.name ?? "?"));
  const gifts = [...game.gifts].sort((a, b) => Number(!photoOf(a.id)) - Number(!photoOf(b.id)) || byInterest(a, b));
  if (gifts.length === 0) {
    return (
      <section className="card now">
        <p className="big">No Gifts opened yet</p>
      </section>
    );
  }
  return (
    <div className="catalog-scroll" ref={scroller}>
      <ul className="catalog" aria-label="Catalog">
        {gifts.map((g) => {
          const photo = photoOf(g.id);
          return (
            <li key={g.id} aria-label={g.name} className={g.frozen ? "card catalog-card frozen" : "card catalog-card"}>
              {photo ? (
                <PostPhoto post={photo} className="catalog-photo" />
              ) : (
                <span className="catalog-photo catalog-none" aria-hidden="true">
                  🎁
                </span>
              )}
              <strong>{g.name}</strong>
              {g.description && <span className="gift-desc">{g.description}</span>}
              <CatalogPitch part={pitchOf(posts, g.id).find((p) => p.status === "visible")} />
              <span className="catalog-meta">
                <span>{holderName(g.holderId)}</span>
                <StealChip gift={g} maxSteals={game.settings.maxSteals} />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The newest part of a Gift's Pitch, on the TV: the holder's own words, in quotes. */
function CatalogPitch({ part }: { part: Post | undefined }) {
  if (!part) return null;
  return (
    <span className="catalog-pitch">
      {part.tagline && <strong className="pitch-tagline">{part.tagline}</strong>}
      {part.text && <>🎤 “{part.text}” </>}
      <span className="muted">— {part.author}</span>
    </span>
  );
}

/** Still in play first, the most stolen (the ones people are fighting over) at the top; Frozen ones sink to the bottom. */
const byInterest = (a: Gift, b: Gift) => Number(a.frozen) - Number(b.frozen) || b.steals - a.steals;

/**
 * The Gifts as a table to read from across the room: each Gift with a Photo if someone posted one, who holds it,
 * and how many Steals it has left. When there are more than fit, it scrolls slowly through them and starts over.
 */
function GiftBoard({ game, posts, spotlightGiftId = null }: { game: GameView; posts: Post[]; spotlightGiftId?: string | null }) {
  const scroller = useRef<HTMLDivElement>(null);
  useAutoScroll(scroller, spotlightGiftId);
  const holderName = (id: string | null) => (id === null ? "On the table" : (game.players.find((p) => p.id === id)?.name ?? "?"));
  // Posts come newest first, so this is the latest Photo of each Gift.
  const photoOf = (giftId: string) => posts.find((p) => p.giftId === giftId && p.status === "visible" && p.photo);
  const gifts = [...game.gifts].sort(byInterest);
  // Room for thumbnails only once there's a Photo to show: until then the names sit at the left edge.
  const photos = gifts.some((g) => photoOf(g.id));
  return (
    <section className={photos ? "card board with-photos" : "card board"} aria-label="Gift board">
      <div className="board-row board-head" aria-hidden="true">
        <span>Gift</span>
        <span>Holder</span>
        <span>Status</span>
      </div>
      <div className="board-scroll" ref={scroller}>
        <ul className="board-list" aria-label="Gifts">
          {gifts.map((g) => {
            const photo = photoOf(g.id);
            const lit = g.id === spotlightGiftId;
            return (
              <li
                key={g.id}
                aria-label={g.name}
                className={["board-row", g.frozen && "frozen", lit && "spotlight"].filter(Boolean).join(" ")}
                data-spotlight={lit ? "true" : undefined}
              >
                <span className="board-gift">
                  {photo ? <PostPhoto post={photo} className="board-photo" /> : photos && <span className="board-photo" aria-hidden="true" />}
                  <span className="board-name">
                    <strong>{g.name}</strong>
                    {g.description && <span className="gift-desc">{g.description}</span>}
                  </span>
                </span>
                <span className="board-holder">{holderName(g.holderId)}</span>
                <span>
                  <StealChip gift={g} maxSteals={game.settings.maxSteals} />
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/** "1/3 steals", turning red with one Steal left; "Frozen" once it can't be stolen. */
function StealChip({ gift, maxSteals }: { gift: Gift; maxSteals: number }) {
  if (gift.frozen) {
    return (
      <span className="chip" data-state="frozen">
        ❄ Frozen
      </span>
    );
  }
  if (maxSteals === 0) return <span className="chip">No steals</span>;
  const state = gift.steals >= maxSteals - 1 ? "last" : gift.steals > 0 ? "stolen" : "fresh";
  return (
    <span className="chip" data-state={state}>
      {gift.steals}/{maxSteals} steals
    </span>
  );
}

/** How fast the board scrolls, and how long it rests at the top and the bottom. */
const SCROLL_PX_PER_SECOND = 40;
const REST_MS = 4000;
/** For anyone who's asked for less motion: a page at a time, each held long enough to read. */
const PAGE_MS = 8000;

/**
 * Scrolls a box slowly to its end whenever its content is taller than it, rests, then jumps back to the top and goes
 * again: the room sees every Gift without anyone touching the screen. Does nothing while everything fits.
 * While a row is lit up (`spotlight`, the Gift just picked) it holds that row in view, then carries on from there.
 */
function useAutoScroll(box: RefObject<HTMLElement | null>, spotlight: string | null = null) {
  const holding = useRef(spotlight);
  holding.current = spotlight;
  useEffect(() => {
    const el = box.current;
    if (!el || typeof requestAnimationFrame !== "function") return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let phase: "top" | "moving" | "bottom" = "top";
    let restUntil = performance.now() + REST_MS;
    let position = 0;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      frame = requestAnimationFrame(step);
      const room = el.scrollHeight - el.clientHeight;
      const elapsed = now - last;
      last = now;
      if (room <= 1) {
        phase = "top";
        position = el.scrollTop = 0;
        restUntil = now + REST_MS;
        return;
      }
      if (holding.current) {
        const row = el.querySelector<HTMLElement>('[data-spotlight="true"]');
        if (row) {
          // The lit row, about a third of the way down; the scrolling picks up from here once it's let go.
          const top = row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
          const target = Math.max(0, Math.min(room, top - el.clientHeight / 3));
          const visible = top >= el.scrollTop && top + row.offsetHeight <= el.scrollTop + el.clientHeight;
          if (!visible) position = el.scrollTop = target;
          phase = position >= room ? "bottom" : "moving";
          restUntil = now + REST_MS;
          return;
        }
      }
      if (now < restUntil) return;
      if (phase === "bottom") {
        phase = "top";
        position = el.scrollTop = 0;
        restUntil = now + REST_MS;
        return;
      }
      phase = "moving";
      if (reduced) {
        position = Math.min(room, position + el.clientHeight * 0.9);
        restUntil = now + PAGE_MS;
      } else {
        position = Math.min(room, position + (SCROLL_PX_PER_SECOND * elapsed) / 1000);
      }
      el.scrollTop = position;
      if (position >= room) {
        phase = "bottom";
        restUntil = now + (reduced ? PAGE_MS : REST_MS);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [box]);
}

/** The last word on the big screen, as v1 ended its results. */
const THANKS = "Thanks for playing! See you next year! 🐘";

const votesText = (n: number) => `${n} ${n === 1 ? "vote" : "votes"}`;

/** Whether the vote takes the place of the plain list of Gifts: it lists them itself, with counts or as a parade. */
const showsVote = (game: GameView) => game.vote.status === "closed" || (game.vote.status === "open" && game.vote.display !== "hidden");

/** After the last Pick: "Game over", then the Worst Gift Vote as the Host runs it. */
function EndOfGame({ game, posts }: { game: GameView; posts: Post[] }) {
  const { vote } = game;
  const holderOf = (giftId: string | null) => {
    const holderId = game.gifts.find((g) => g.id === giftId)?.holderId;
    return game.players.find((p) => p.id === holderId)?.name ?? "nobody";
  };

  if (vote.status === "none") {
    return (
      // One slim line, so the board of who went home with what starts right under the banner.
      <section className="card now game-over-line">
        <h2 className="big">Game over</h2>
        <p className="thanks">{THANKS}</p>
      </section>
    );
  }

  if (vote.status === "closed") {
    const counts = vote.counts ?? {};
    const winner = game.gifts.find((g) => g.id === vote.winner);
    // Posts come newest first: the latest Photo of the winner, if anyone posted one.
    const photo = winner && posts.find((p) => p.giftId === winner.id && p.status === "visible" && p.photo);
    // Most votes first; the winner leads any Gifts it tied with, since the Host picked it. Five places, as in v1.
    const podium = game.gifts
      .filter((g) => (counts[g.id] ?? 0) > 0)
      .sort((a, b) => (counts[b.id] ?? 0) - (counts[a.id] ?? 0) || Number(b.id === vote.winner) - Number(a.id === vote.winner))
      .slice(0, 5);
    return (
      <section className="card now reveal" aria-label="Results">
        {winner ? (
          <div className="reveal-winner">
            {photo && <PostPhoto post={photo} className="reveal-photo" full />}
            <div>
              <p className="label">The votes are in</p>
              <p className="big">Worst Gift: {winner.name}</p>
              <p className="medium">{holderOf(winner.id)} picks a prize!</p>
            </div>
          </div>
        ) : (
          <p className="big">Nobody voted</p>
        )}
        {podium.length > 0 && (
          <ol className="podium" aria-label="Results">
            {podium.map((g, rank) => (
              <li key={g.id} data-rank={rank + 1}>
                <strong>{g.name}</strong> <span className="muted">· {holderOf(g.id)} · {votesText(counts[g.id] ?? 0)}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="thanks">{THANKS}</p>
      </section>
    );
  }

  return (
    <>
      <section className="card now" aria-live="polite">
        <p className="big">Vote for the worst Gift!</p>
        <p className="medium">{votesText(vote.cast)} cast</p>
        <p className="muted">Scan the code below, sign in, and vote on your phone.</p>
      </section>
      {vote.display === "live" && vote.counts && <Tally game={game} counts={vote.counts} holderOf={holderOf} />}
      {vote.display === "parade" && <Parade game={game} posts={posts} holderOf={holderOf} />}
    </>
  );
}

/**
 * The counts so far, as bars against the leader: the most votes at the top (ties in the order the Gifts were opened),
 * so the leaders stay in sight. When there are more than fit, it scrolls slowly through them like the board.
 */
function Tally({ game, counts, holderOf }: { game: GameView; counts: Record<string, number>; holderOf: (id: string) => string }) {
  const scroller = useRef<HTMLDivElement>(null);
  useAutoScroll(scroller);
  const most = Math.max(1, ...Object.values(counts));
  const votesFor = (giftId: string) => counts[giftId] ?? 0;
  // game.gifts is in opening order, and sort is stable, so ties keep it.
  const gifts = [...game.gifts].sort((a, b) => votesFor(b.id) - votesFor(a.id));
  return (
    <section className="card tally-card">
      <div className="tally-scroll" ref={scroller}>
        <ol className="tally" aria-label="Votes so far">
          {gifts.map((g) => (
            <li key={g.id} aria-label={g.name}>
              <span className="tally-bar" style={{ width: `${(votesFor(g.id) / most) * 100}%` }} />
              <span className="tally-text">
                <strong>{g.name}</strong> <span className="muted">· {holderOf(g.id)}</span>
              </span>
              <span className="tally-count">{votesText(votesFor(g.id))}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Every Gift scrolling slowly past (with a Photo of it, if someone posted one), to remind the room what's out there. */
function Parade({ game, posts, holderOf }: { game: GameView; posts: Post[]; holderOf: (id: string) => string }) {
  const photoOf = (giftId: string) => posts.find((p) => p.giftId === giftId && p.status === "visible" && p.photo);
  const items = (copy: boolean) =>
    game.gifts.map((g) => {
      const photo = photoOf(g.id);
      return (
        <li key={`${copy}-${g.id}`} className="parade-item">
          {photo && <PostPhoto post={photo} className="parade-photo" />}
          <span>
            <strong>{g.name}</strong> <span className="muted">· {holderOf(g.id)}</span>
          </span>
        </li>
      );
    });
  return (
    <section className="card parade-window">
      {/* Two copies one after the other, so the loop never shows a gap; only the first is read out. */}
      <div className="parade-track" style={{ animationDuration: `${Math.max(12, game.gifts.length * 4)}s` }}>
        <ul className="parade" aria-label="Gift parade">
          {items(false)}
        </ul>
        <ul className="parade" aria-hidden="true">
          {items(true)}
        </ul>
      </div>
    </section>
  );
}

/** How many Posts the room sees at once: few enough to read from across it. */
const ON_SCREEN = 6;

/**
 * The newest visible Posts. The screen is often opened in the Host's own browser, which is sent Pending and
 * Hidden Posts too; the whole room sees this screen, so it shows only what everyone may see.
 */
function LatestPosts({ game, posts }: { game: GameView; posts: Post[] }) {
  const latest = posts.filter((p) => p.status === "visible").slice(0, ON_SCREEN);
  const giftName = (giftId: string | null) => game.gifts.find((g) => g.id === giftId)?.name;
  return (
    <section className="card" aria-label="Posts">
      <p className="label">Latest Posts</p>
      <div role="feed" aria-label="Latest Posts" className="screen-posts">
        {latest.length === 0 && <p className="muted">Post from your phone and it shows up here.</p>}
        {latest.map((p) => (
          <article key={p.id} className="screen-post">
            <PostPhoto post={p} className="screen-photo" />
            <p>
              <strong>{p.author}</strong>
              {giftName(p.giftId) && <span className="muted"> · about {giftName(p.giftId)}</span>}
            </p>
            {p.replyTo && <QuoteCard quote={p.replyTo} />}
            {p.text && <p className="post-text">{p.text}</p>}
            <Reactions gameId={game.id} post={p} readOnly />
          </article>
        ))}
      </div>
    </section>
  );
}

/** The QR code for following along; `big` fills the screen, for when the Host puts it up on its own. */
/** How to join: the QR code and the link. Big, it fills the screen; `waiting` adds how many are in before the start. */
/**
 * Before the start, whether to ask guests to check in: once the Host opens check-in in a Game made for later, or while
 * anyone from a Right-now Game's guest list has yet to say they brought their gift.
 */
function checkingIn(game: GameView): boolean {
  return game.checkIn.open || game.checkIn.waiting.length > 0;
}

/** Before the start: how many have checked in while check-in is on, or how many have signed up. */
function waitingLine(game: GameView): string {
  const players = game.players.length;
  if (checkingIn(game)) return `Check in on your phone · ${players - game.checkIn.waiting.length} of ${players} checked in so far`;
  return `Waiting for the Host to start · ${players} ${players === 1 ? "player" : "players"} so far`;
}

function Join({ gameId, keyword = "", big = false, waiting }: { gameId: string; keyword?: string; big?: boolean; waiting?: string | undefined }) {
  const url = `${window.location.origin}/games/${gameId}`;
  const qr = useMemo(() => `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(url, { border: 2 }))}`, [url]);
  return (
    <section className={big ? "card join join-big" : "card join"} aria-label="Join">
      <img src={qr} alt="QR code to join this Game" width={220} height={220} />
      <div>
        <p className="label">Follow along on your phone</p>
        <p className="url">{url}</p>
        {keyword && (
          <p className="join-keyword">
            Can't scan? Go to <strong>{window.location.host}</strong> and type <strong className="keyword">{keyword}</strong>
          </p>
        )}
        <p className="join-note">Phones can't change the game: only the Hosts can.</p>
        {waiting !== undefined && (
          <p className="join-waiting" aria-live="polite">
            {waiting}
          </p>
        )}
      </div>
    </section>
  );
}
