import { describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";
import { capturingMailer, post, signIn } from "./support.js";

type Shown = {
  later: boolean;
  phase: string;
  checkIn: { open: boolean; waiting: string[] };
  players: { id: string; name: string }[];
  active: string[];
  onDeck: string[];
  me: { playerId: string } | null;
  myName: { name: string | null } | null;
};

const patch = (body: unknown, cookie: string) => ({ ...post(body, cookie), method: "PATCH" });

/**
 * A Self sign-up Game made for later. Ann signed up ahead from the link; Bob is on the guest list (an invitation);
 * Cat has no phone, so the Host typed her in; the Host plays too, as Hal.
 */
async function later({ isLater = true } = {}) {
  const { sent, mailer } = capturingMailer();
  // Draws whoever comes first among those offered, so tests see who was drawable.
  const offered: string[][] = [];
  const { app } = createServer({ dbPath: ":memory:", mailer, draw: (candidates) => (offered.push([...candidates].sort()), [...candidates].sort()[0]!) });
  const host = await signIn(app, sent, "host@example.com");
  const created = await app.request("/api/games", post({ settings: { activeSlots: 1, maxSteals: 3 }, rosterMode: "self", later: isLater }, host));
  const { id } = (await created.json()) as { id: string };
  const game = async (cookie = host) => (await (await app.request(`/api/games/${id}`, { headers: { cookie } })).json()) as Shown;
  const command = (body: unknown, cookie = host) => app.request(`/api/games/${id}/commands`, post(body, cookie));
  const ann = await signIn(app, sent, "ann@example.com");
  await app.request(`/api/games/${id}/join`, post({ name: "Ann" }, ann));
  await app.request(`/api/games/${id}/guest-list`, post({ name: "Bob", email: "bob@example.com" }, host));
  const bob = await signIn(app, sent, "bob@example.com");
  await command({ type: "AddPlayer", playerId: "cat", name: "Cat" });
  const { players } = await game();
  const idOf = (name: string) => players.find((p) => p.name === name)!.id;
  await command({ type: "AddPlayer", playerId: "hal", name: "Hal" });
  await app.request(`/api/games/${id}/people/${encodeURIComponent("host@example.com")}`, post({ playsAs: "hal" }, host));
  const openCheckIn = (cookie = host) => app.request(`/api/games/${id}/check-in`, { method: "POST", headers: { cookie } });
  const answer = (cookie: string, playing: boolean) => app.request(`/api/games/${id}/me/check-in`, post({ playing }, cookie));
  return { app, sent, id, host, ann, bob, game, command, openCheckIn, answer, offered, annId: idOf("Ann"), bobId: idOf("Bob") };
}

describe("A Game made for later", () => {
  it("is said so on the Game, and has no check-in open to begin with", async () => {
    const { game } = await later();
    expect(await game()).toMatchObject({ later: true, phase: "setup", checkIn: { open: false, waiting: [] } });
  });

  it("can't start before check-in opens", async () => {
    const { command, game } = await later();
    const res = await command({ type: "StartGame" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "CheckInFirst" });
    expect((await game()).phase).toBe("setup");
  });

  it("opens check-in for everyone who signed up ahead; the Host's typed-in Players and the Host's own count as here", async () => {
    const { openCheckIn, game, annId, bobId } = await later();
    expect((await openCheckIn()).status).toBe(200);
    expect((await game()).checkIn).toEqual({ open: true, waiting: [annId, bobId] });
    expect((await game()).phase).toBe("setup"); // checking in isn't starting
  });

  it("checks in a Player from their own phone, and only them", async () => {
    const { openCheckIn, answer, ann, game, bobId } = await later();
    await openCheckIn();
    expect((await answer(ann, true)).status).toBe(200);
    expect((await game()).checkIn.waiting).toEqual([bobId]);
  });

  it("makes someone who forgot their gift a Guest by the same name, who can still post", async () => {
    const { app, id, openCheckIn, answer, bob, game, annId } = await later();
    await openCheckIn();
    expect((await answer(bob, false)).status).toBe(200);

    const shown = await game(bob);
    expect(shown.players.map((p) => p.name)).not.toContain("Bob");
    expect(shown.me).toBeNull();
    expect(shown.myName?.name).toBe("Bob");
    expect(shown.checkIn.waiting).toEqual([annId]);
    expect((await app.request(`/api/games/${id}/posts`, post({ text: "Left it on the counter!" }, bob))).status).toBe(201);
    const posts = (await (await app.request(`/api/games/${id}/posts`, { headers: { cookie: bob } })).json()) as { author: string }[];
    expect(posts[0]!.author).toBe("Bob");
  });

  it("starts drawing only from those checked in; someone who checks in later joins the line", async () => {
    const { openCheckIn, answer, ann, bob, command, game, offered, annId, bobId } = await later();
    await openCheckIn();
    await answer(ann, true);
    expect((await command({ type: "StartGame" })).status).toBe(200);
    expect(offered[0]).toEqual([annId, "cat", "hal"].sort());
    expect(JSON.stringify(offered)).not.toContain(bobId);

    await answer(bob, true);
    expect((await game()).checkIn.waiting).toEqual([]);
    // The next draw, after a Turn, offers Bob too.
    await command({ type: "OpenGift", playerId: (await game()).active[0], giftId: "g1", name: "Mug" });
    expect(offered.at(-1)).toContain(bobId);
  });

  it("lets the Host or a Co-host check someone in", async () => {
    const { openCheckIn, command, game, annId, bobId } = await later();
    await openCheckIn();
    expect((await command({ type: "ConfirmPlayer", playerId: annId })).status).toBe(200);
    expect((await game()).checkIn.waiting).toEqual([bobId]);
  });

  it("leaves opening check-in to the Host and Co-hosts", async () => {
    const { openCheckIn, ann, game } = await later();
    expect((await openCheckIn(ann)).status).toBe(403);
    expect((await game()).checkIn.open).toBe(false);
  });

  it("can be switched to right now, or back, until check-in opens", async () => {
    const { app, id, host, openCheckIn, game } = await later();
    expect((await app.request(`/api/games/${id}/options`, patch({ later: false }, host))).status).toBe(200);
    expect((await game()).later).toBe(false);
    await app.request(`/api/games/${id}/options`, patch({ later: true }, host));
    await openCheckIn();
    expect((await app.request(`/api/games/${id}/options`, patch({ later: false }, host))).status).toBe(409);
    expect((await game()).later).toBe(true);
  });
});

describe("Staff who joined as Players themselves", () => {
  /**
   * A Self sign-up Game made for later, where nobody used the Co-hosts panel's "plays as": the Host signed up from the
   * link as Hal, Cody was on the guest list and was then made a Co-host, Dee signed up and was made a Co-host, and
   * Ann is an ordinary Player who signed up ahead.
   */
  async function selfJoinedStaff() {
    const { sent, mailer } = capturingMailer();
    const { app } = createServer({ dbPath: ":memory:", mailer });
    const host = await signIn(app, sent, "host@example.com");
    const created = await app.request("/api/games", post({ settings: { activeSlots: 1, maxSteals: 3 }, rosterMode: "self", later: true }, host));
    const { id } = (await created.json()) as { id: string };
    const game = async () => (await (await app.request(`/api/games/${id}`, { headers: { cookie: host } })).json()) as Shown;
    await app.request(`/api/games/${id}/join`, post({ name: "Hal" }, host));
    await app.request(`/api/games/${id}/guest-list`, post({ name: "Cody", email: "cody@example.com" }, host));
    await signIn(app, sent, "cody@example.com");
    expect((await app.request(`/api/games/${id}/cohosts`, post({ email: "cody@example.com" }, host))).status).toBe(204);
    const dee = await signIn(app, sent, "dee@example.com");
    await app.request(`/api/games/${id}/join`, post({ name: "Dee" }, dee));
    const people = ((await (await app.request(`/api/games/${id}/people`, { headers: { cookie: host } })).json()) as { people: { key: string; name: string | null }[] }).people;
    const deeKey = people.find((p) => p.name === "Dee")!.key;
    expect((await app.request(`/api/games/${id}/people/${deeKey}`, post({ cohost: true }, host))).status).toBe(204);
    const ann = await signIn(app, sent, "ann@example.com");
    await app.request(`/api/games/${id}/join`, post({ name: "Ann" }, ann));
    const { players } = await game();
    const idOf = (name: string) => players.find((p) => p.name === name)!.id;
    const openCheckIn = () => app.request(`/api/games/${id}/check-in`, { method: "POST", headers: { cookie: host } });
    return { game, openCheckIn, idOf };
  }

  it("count as checked in when check-in opens, however they joined; ordinary Players who signed up ahead still check in", async () => {
    const { game, openCheckIn, idOf } = await selfJoinedStaff();
    expect((await openCheckIn()).status).toBe(200);

    const { waiting } = (await game()).checkIn;
    expect(waiting).toEqual([idOf("Ann")]);
    for (const staff of ["Hal", "Cody", "Dee"]) expect(waiting).not.toContain(idOf(staff));
  });
});

describe("A Game made for right now", () => {
  it("has no check-in; those who signed up in the room are drawable, but a guest-list Player confirms their gift first", async () => {
    const { command, openCheckIn, game, offered, annId, bobId } = await later({ isLater: false });
    expect((await game()).later).toBe(false);
    expect((await openCheckIn()).status).toBe(409);
    // Bob was put on the guest list by the Host: good intentions, but is his gift here? He says so on his phone.
    expect((await game()).checkIn).toEqual({ open: false, waiting: [bobId] });
    expect((await command({ type: "StartGame" })).status).toBe(200);
    expect(offered[0]).toEqual([annId, "cat", "hal"].sort());
  });

  it("asks the guest-list Player on their phone, and draws them once they confirm", async () => {
    const { game, answer, bob, bobId } = await later({ isLater: false });
    expect((await answer(bob, true)).status).toBe(200);
    expect((await game()).checkIn.waiting).toEqual([]);
    expect((await game(bob)).me).toEqual({ playerId: bobId });
  });
});

describe("Not playing after all", () => {
  it("takes a Player off the Players, as a Guest by the same name, and tells the Staff until one says OK", async () => {
    const { app, id, host, ann, annId, game, answer } = await later({ isLater: false });
    expect((await answer(ann, false)).status).toBe(200);
    const shown = await game(ann);
    expect(shown.players.map((p) => p.id)).not.toContain(annId);
    expect(shown.myName?.name).toBe("Ann");

    const left = async (cookie = host) => (await app.request(`/api/games/${id}/left`, { headers: { cookie } })).json() as Promise<{ left: { key: string; name: string }[] }>;
    const { left: notes } = await left();
    expect(notes.map((l) => l.name)).toEqual(["Ann"]);
    expect((await app.request(`/api/games/${id}/left`, { headers: { cookie: ann } })).status).toBe(403);
    await app.request(`/api/games/${id}/left/${notes[0]!.key}`, { method: "DELETE", headers: { cookie: host } });
    expect((await left()).left).toEqual([]);
  });

  it("is refused while it's their own Turn: the Host sorts that out", async () => {
    const { command, answer, ann, annId, game } = await later({ isLater: false });
    await command({ type: "StartGame" });
    const { active, onDeck } = await game();
    // Ann has to leave early: the Host calls her next, and she's up within a Turn or two. (Her id is random, so the
    // Draw may already have called her, up now or On Deck: then there's nothing to call.)
    if (!active.includes(annId) && !onDeck.includes(annId)) expect((await command({ type: "CallNext", playerId: annId })).status).toBe(200);
    for (let turn = 1; (await game()).active[0] !== annId; turn++) {
      await command({ type: "OpenGift", playerId: (await game()).active[0]!, giftId: `g${turn}`, name: "Mug" });
    }
    expect((await game()).active).toEqual([annId]);
    const res = await answer(ann, false);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "YourTurn" });
  });
});

describe("Who's watching", () => {
  it("lists for the Host and Co-hosts everyone signed in who isn't playing, by name, never by email", async () => {
    const { app, sent, id, host, ann, openCheckIn, answer, bob } = await later();
    const dot = await signIn(app, sent, "dot@example.com");
    await app.request(`/api/games/${id}`, { headers: { cookie: dot } }); // opened it: no name yet
    const eve = await signIn(app, sent, "eve@example.com");
    await app.request(`/api/games/${id}/me/name`, post({ name: "Eve" }, eve));
    await openCheckIn();
    await answer(bob, false); // forgot his gift: he's watching now
    const watchers = async (cookie = host) => app.request(`/api/games/${id}/watchers`, { headers: { cookie } });

    const res = await watchers();
    expect(res.status).toBe(200);
    expect(((await res.json()) as { watchers: { name: string | null }[] }).watchers.map((w) => w.name)).toEqual(["Bob", "Eve", null]);
    expect(JSON.stringify(await (await watchers()).json())).not.toContain("@");
    expect((await watchers(ann)).status).toBe(403);
  });
});
