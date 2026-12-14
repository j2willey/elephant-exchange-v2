import { describe, expect, it } from "vitest";
import type { DrawFn } from "@elephant/rules";
import { createServer } from "../src/server.js";
import { capturingMailer, hostGame, post, scriptedDraw } from "./support.js";

/** A Game with a signed-in Host, and a way to send it commands as that Host. */
async function setup(draw?: DrawFn) {
  const { sent, mailer } = capturingMailer();
  const { app } = createServer({ dbPath: ":memory:", mailer, ...(draw ? { draw } : {}) });
  const { id, cookie } = await hostGame(app, sent);
  const send = (command: unknown) => app.request(`/api/games/${id}/commands`, post(command, cookie));
  return { app, id, cookie, send };
}

describe("Commands over HTTP", () => {
  it("applies commands sent at the same moment one after the other, losing none", async () => {
    const { app, id, cookie, send } = await setup();

    const answers = await Promise.all([
      send({ type: "AddPlayer", playerId: "ann", name: "Ann" }),
      send({ type: "AddPlayer", playerId: "bob", name: "Bob" }),
      app.request(`/api/games/${id}/options`, { ...post({ tagline: "It's a gas!" }, cookie), method: "PATCH" }),
      send({ type: "AddPlayer", playerId: "cat", name: "Cat" }),
    ]);

    expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    const game = (await (await app.request(`/api/games/${id}`)).json()) as { players: { id: string }[]; tagline: string };
    expect(game.players.map((p) => p.id).sort()).toEqual(["ann", "bob", "cat"]);
    expect(game.tagline).toBe("It's a gas!");
  });

  it("applies a command and answers with the Game as it now stands", async () => {
    const { app, id, send } = await setup(scriptedDraw(["ann", "bob"]));

    await send({ type: "AddPlayer", playerId: "ann", name: "Ann" });
    await send({ type: "AddPlayer", playerId: "bob", name: "Bob" });
    await send({ type: "StartGame" });
    const res = await send({ type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      phase: "playing",
      players: [
        { id: "ann", name: "Ann" },
        { id: "bob", name: "Bob" },
      ],
      active: ["bob"],
      onDeck: [],
      gifts: [{ id: "g1", name: "Socks", holderId: "ann", steals: 0, frozen: false }],
    });
    // The fetched Game agrees with what the command answered.
    expect(await (await app.request(`/api/games/${id}`)).json()).toMatchObject({ active: ["bob"] });
  });

  it("shows each Gift's journey, by Player id: who opened it and who stole it", async () => {
    const { app, id, send } = await setup(scriptedDraw(["ann", "bob", "cat"]));
    for (const name of ["Ann", "Bob", "Cat"]) await send({ type: "AddPlayer", playerId: name.toLowerCase(), name });
    await send({ type: "StartGame" });
    await send({ type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    await send({ type: "Steal", playerId: "bob", giftId: "g1" });

    expect(await (await app.request(`/api/games/${id}`)).json()).toMatchObject({
      gifts: [{ id: "g1", history: [{ kind: "opened", playerId: "ann" }, { kind: "stolen", playerId: "bob" }] }],
    });
  });

  it("shows the night's awards once earned: who was stolen from most, and the longest run of Steals", async () => {
    const { app, id, send } = await setup(scriptedDraw(["ann", "bob", "cat"]));
    for (const name of ["Ann", "Bob", "Cat"]) await send({ type: "AddPlayer", playerId: name.toLowerCase(), name });
    await send({ type: "StartGame" });
    await send({ type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    expect(await (await app.request(`/api/games/${id}`)).json()).toMatchObject({ awards: { mostStolenFrom: null, longestChain: null } });

    await send({ type: "OpenGift", playerId: "bob", giftId: "g2", name: "Mug" });
    await send({ type: "Steal", playerId: "cat", giftId: "g1" });
    await send({ type: "Steal", playerId: "ann", giftId: "g2" });

    expect(await (await app.request(`/api/games/${id}`)).json()).toMatchObject({ awards: { mostStolenFrom: null, longestChain: { count: 2, giftIds: ["g1", "g2"] } } });
  });

  it("opens a Gift with no name, to be named later, and still wants one when it's named", async () => {
    const { id, app, send } = await setup(scriptedDraw(["ann", "bob"]));
    await send({ type: "AddPlayer", playerId: "ann", name: "Ann" });
    await send({ type: "AddPlayer", playerId: "bob", name: "Bob" });
    await send({ type: "StartGame" });

    const res = await send({ type: "OpenGift", playerId: "ann", giftId: "g1", name: "   " });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ gifts: [{ id: "g1", name: "Ann's gift", named: false }] });

    expect((await send({ type: "DescribeGift", giftId: "g1", name: "", description: "" })).status).toBe(400);
    await send({ type: "DescribeGift", giftId: "g1", name: "Lava lamp", description: "" });
    expect(await (await app.request(`/api/games/${id}`)).json()).toMatchObject({ gifts: [{ name: "Lava lamp", named: true }] });
  });

  it("takes a Gift's description when it's opened, and a correction to it at any time, even after the Game ends", async () => {
    const { app, id, send } = await setup(scriptedDraw(["ann", "bob"]));
    await send({ type: "AddPlayer", playerId: "ann", name: "Ann" });
    await send({ type: "AddPlayer", playerId: "bob", name: "Bob" });
    await send({ type: "StartGame" });
    await send({ type: "OpenGift", playerId: "ann", giftId: "g1", name: "Espresso machine", description: "Breville, barely used" });
    expect(await (await app.request(`/api/games/${id}`)).json()).toMatchObject({ gifts: [{ name: "Espresso machine", description: "Breville, barely used" }] });

    await send({ type: "EndGame" });
    const res = await send({ type: "DescribeGift", giftId: "g1", name: "Espresso maker", description: "  " });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ gifts: [{ name: "Espresso maker", description: "" }] });
  });

  it("refuses a move the rules don't allow with 409 and the rule's code, changing nothing", async () => {
    const { app, id, send } = await setup(scriptedDraw(["ann", "bob"]));
    await send({ type: "AddPlayer", playerId: "ann", name: "Ann" });
    await send({ type: "AddPlayer", playerId: "bob", name: "Bob" });
    await send({ type: "StartGame" });

    const res = await send({ type: "OpenGift", playerId: "bob", giftId: "g1", name: "Socks" });

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "NotActive" });
    expect(await (await app.request(`/api/games/${id}`)).json()).toMatchObject({ gifts: [] });
  });

  it("rejects a malformed command with 400", async () => {
    const { send } = await setup();

    expect((await send({ type: "Explode" })).status).toBe(400);
    expect((await send({ type: "AddPlayer", playerId: "ann" })).status).toBe(400); // no name
    expect((await send({ type: "ChangeSettings", settings: { activeSlots: 0 } })).status).toBe(400);
  });

  it("answers 404 for commands to a Game that doesn't exist", async () => {
    const { app, cookie } = await setup();
    expect((await app.request("/api/games/nope/commands", post({ type: "StartGame" }, cookie))).status).toBe(404);
  });

  it("numbers every change, so a screen can tell which copy of the Game is newest", async () => {
    const { app, id, send } = await setup(scriptedDraw(["ann", "bob"]));
    const versionOf = async (res: Response | Promise<Response>) => ((await (await res).json()) as { version: number }).version;
    const v0 = await versionOf(app.request(`/api/games/${id}`));

    const v1 = await versionOf(send({ type: "AddPlayer", playerId: "ann", name: "Ann" }));
    const v2 = await versionOf(send({ type: "AddPlayer", playerId: "bob", name: "Bob" }));
    await send({ type: "Undo" }); // refused: changes nothing

    expect(v1).toBeGreaterThan(v0);
    expect(v2).toBeGreaterThan(v1);
    expect(await versionOf(app.request(`/api/games/${id}`))).toBe(v2);
  });

  it("says which Pick an Undo would take back, by ids, and nothing once there's none", async () => {
    const { app, id, send } = await setup(scriptedDraw(["ann", "bob"]));
    await send({ type: "AddPlayer", playerId: "ann", name: "Ann" });
    await send({ type: "AddPlayer", playerId: "bob", name: "Bob" });
    expect(await (await send({ type: "StartGame" })).json()).toMatchObject({ lastPick: null });

    expect(await (await send({ type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" })).json()).toMatchObject({ lastPick: { kind: "open", playerId: "ann", giftId: "g1" } });
    expect(await (await send({ type: "Steal", playerId: "bob", giftId: "g1" })).json()).toMatchObject({
      lastPick: { kind: "steal", playerId: "bob", fromPlayerId: "ann", giftId: "g1" },
    });

    await send({ type: "Undo" });
    expect(await (await app.request(`/api/games/${id}`)).json()).toMatchObject({ lastPick: null });
  });

  it("says which Gift each Victim can't steal straight back (No Take-Backs), so consoles needn't offer it", async () => {
    const { app, id, send } = await setup(scriptedDraw(["ann", "bob"]));
    await send({ type: "AddPlayer", playerId: "ann", name: "Ann" });
    await send({ type: "AddPlayer", playerId: "bob", name: "Bob" });
    expect(await (await send({ type: "StartGame" })).json()).toMatchObject({ takenFrom: {} });
    await send({ type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });

    expect(await (await send({ type: "Steal", playerId: "bob", giftId: "g1" })).json()).toMatchObject({ takenFrom: { ann: "g1" } });
    expect(await (await send({ type: "OpenGift", playerId: "ann", giftId: "g2", name: "Mug" })).json()).toMatchObject({ takenFrom: {} });
    await send({ type: "Undo" });
    expect(await (await app.request(`/api/games/${id}`)).json()).toMatchObject({ takenFrom: { ann: "g1" } });
  });

  it("says how many Picks so far and when the Game started, for the Host's pacing", async () => {
    let ms = Date.UTC(2026, 11, 13, 19, 0, 0);
    const { sent, mailer } = capturingMailer();
    const { app } = createServer({ dbPath: ":memory:", mailer, draw: scriptedDraw(["ann", "bob"]), now: () => new Date(ms) });
    const { id, cookie } = await hostGame(app, sent);
    const send = (command: unknown) => app.request(`/api/games/${id}/commands`, post(command, cookie));
    await send({ type: "AddPlayer", playerId: "ann", name: "Ann" });
    expect(await (await send({ type: "AddPlayer", playerId: "bob", name: "Bob" })).json()).toMatchObject({ picks: 0, startedAt: null });

    ms += 60_000;
    const startedAt = ms;
    expect(await (await send({ type: "StartGame" })).json()).toMatchObject({ picks: 0, startedAt });
    ms += 60_000;
    await send({ type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    expect(await (await send({ type: "Steal", playerId: "bob", giftId: "g1" })).json()).toMatchObject({ picks: 2, startedAt });
  });

  it("shows how many leftover Gifts are still unopened during the Final Round", async () => {
    const { send } = await setup(scriptedDraw(["ann", "bob"]));
    await send({ type: "AddPlayer", playerId: "ann", name: "Ann" });
    await send({ type: "AddPlayer", playerId: "bob", name: "Bob" });
    await send({ type: "StartGame" });
    await send({ type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    await send({ type: "OpenGift", playerId: "bob", giftId: "g2", name: "Mug" });

    const started = await send({ type: "StartFinalRound", finalists: 2, leftoverGifts: 2 });
    expect(await started.json()).toMatchObject({ phase: "finalRound", leftoverGifts: 2, active: ["ann"], onDeck: ["bob"] });

    const opened = await send({ type: "OpenGift", playerId: "ann", giftId: "g3", name: "Candle" });
    expect(await opened.json()).toMatchObject({ leftoverGifts: 1 });
  });
});

describe("Two Hosts entering at once, over HTTP", () => {
  async function twoUp() {
    const ctx = await setup(scriptedDraw(["ann", "bob", "cat", "dev"]));
    for (const name of ["Ann", "Bob", "Cat", "Dev"]) await ctx.send({ type: "AddPlayer", playerId: name.toLowerCase(), name });
    await ctx.send({ type: "ChangeSettings", settings: { activeSlots: 2 } });
    await ctx.send({ type: "StartGame" });
    await ctx.send({ type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    return ctx;
  }

  it("refuses a Steal from someone the Gift has already left, with the code Changed", async () => {
    const { send } = await twoUp();
    expect((await send({ type: "Steal", playerId: "bob", giftId: "g1", fromPlayerId: "ann" })).status).toBe(200);
    const res = await send({ type: "Steal", playerId: "cat", giftId: "g1", fromPlayerId: "ann" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "Changed", message: expect.stringContaining("Socks is now with Bob") });
  });

  it("refuses an Undo of a Pick that's no longer the last", async () => {
    const { send } = await twoUp();
    await send({ type: "OpenGift", playerId: "bob", giftId: "g2", name: "Mug" });
    const res = await send({ type: "Undo", expect: { kind: "open", playerId: "ann", giftId: "g1" } });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "Changed" });
  });

  it("swaps two Players' Gifts recorded the wrong way round", async () => {
    const { send } = await twoUp();
    await send({ type: "OpenGift", playerId: "bob", giftId: "g2", name: "Mug" });
    const res = await send({ type: "SwapHolders", giftId: "g1", holderId: "ann", otherGiftId: "g2", otherHolderId: "bob" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      gifts: [
        { id: "g1", holderId: "bob", history: [{ kind: "opened", playerId: "bob" }] },
        { id: "g2", holderId: "ann", history: [{ kind: "opened", playerId: "ann" }] },
      ],
      lastPick: null,
    });
  });
});
