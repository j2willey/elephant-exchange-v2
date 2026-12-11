import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { games, openDb } from "../src/db.js";
import { createServer } from "../src/server.js";
import type { ServerHealth } from "../src/system.js";
import { capturingMailer, hostGame, post, scriptedDraw, signIn } from "./support.js";

/**
 * My Games lists each Game's phase and how many Players it has. Those are kept beside the log as it grows, so the
 * list never has to replay a Game's log into memory: a Host with many old Games doesn't load them all to see the list.
 */
describe("My Games, without replaying the Games", () => {
  let dir: string;
  let dbPath: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "elephant-my-games-"));
    dbPath = join(dir, "games.db");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const { sent, mailer } = capturingMailer();
  /** A server on the database file, as after a restart: nothing in memory yet. */
  const restarted = () => createServer({ dbPath, mailer, adminEmails: ["boss@example.org"], draw: scriptedDraw(["ann", "bob"]) });

  /** What a fresh server lists for the Host, and how many Games it had to load to do it. */
  async function listedAfterRestart(cookie: string, admin: string) {
    const { app } = restarted();
    const mine = (await (await app.request("/api/games", { headers: { cookie } })).json()) as { id: string; phase: string; players: number }[];
    const [me] = ((await (await app.request("/api/admin/system", { headers: { cookie: admin } })).json()) as { servers: ServerHealth[] }).servers;
    return { mine, loaded: me!.gamesInMemory, app };
  }

  it("keeps the phase and the count of Players right through a Game, Undo included, with no Game loaded", async () => {
    const first = createServer({ dbPath, mailer, adminEmails: ["boss@example.org"], draw: scriptedDraw(["ann", "bob"]) });
    const { id, cookie } = await hostGame(first.app, sent);
    const admin = await signIn(first.app, sent, "boss@example.org");
    const send = async (command: unknown) => expect((await first.app.request(`/api/games/${id}/commands`, post(command, cookie))).status).toBe(200);

    const steps: [string, unknown[], string, number][] = [
      ["a new Game", [], "setup", 0],
      ["Players added", [{ type: "AddPlayer", playerId: "ann", name: "Ann" }, { type: "AddPlayer", playerId: "bob", name: "Bob" }, { type: "AddPlayer", playerId: "cat", name: "Cat" }], "setup", 3],
      ["a Player removed", [{ type: "RemovePlayer", playerId: "cat" }], "setup", 2],
      ["the start", [{ type: "StartGame" }], "playing", 2],
      ["Gifts opened", [{ type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" }, { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Mug" }], "playing", 2],
      // Undo takes back a Pick (never a change of phase or of the Players), and the count stays right through it.
      ["an Undo", [{ type: "Undo" }], "playing", 2],
      ["the Gift opened again", [{ type: "OpenGift", playerId: "bob", giftId: "g2", name: "Mug" }], "playing", 2],
      ["the Final Round", [{ type: "StartFinalRound", finalists: 1, leftoverGifts: 0 }], "finalRound", 2],
      ["the end", [{ type: "EndGame" }], "ended", 2],
    ];
    for (const [label, commands, phase, players] of steps) {
      for (const command of commands) await send(command);
      const { mine, loaded, app } = await listedAfterRestart(cookie, admin);
      expect(mine, label).toEqual([expect.objectContaining({ id, phase, players })]);
      expect(loaded, `${label}: Games loaded to list them`).toBe(0);
      // And it agrees with the Game itself, replayed from its log.
      const game = (await (await app.request(`/api/games/${id}`)).json()) as { phase: string; players: unknown[] };
      expect([game.phase, game.players.length], label).toEqual([phase, players]);
    }
  });

  it("fills in a Game kept from before, once, the first time it's listed", async () => {
    const first = createServer({ dbPath, mailer, adminEmails: ["boss@example.org"], draw: scriptedDraw(["ann", "bob"]) });
    const { id, cookie } = await hostGame(first.app, sent);
    const admin = await signIn(first.app, sent, "boss@example.org");
    for (const command of [{ type: "AddPlayer", playerId: "ann", name: "Ann" }, { type: "AddPlayer", playerId: "bob", name: "Bob" }, { type: "StartGame" }]) {
      await first.app.request(`/api/games/${id}/commands`, post(command, cookie));
    }
    // As a row from before these were kept (or restored from an older backup) has them.
    openDb(dbPath).update(games).set({ phase: null, playerCount: null }).where(eq(games.id, id)).run();

    const once = await listedAfterRestart(cookie, admin);
    expect(once.mine).toEqual([expect.objectContaining({ id, phase: "playing", players: 2 })]);
    expect(once.loaded).toBe(1);
    expect(openDb(dbPath).select({ phase: games.phase, playerCount: games.playerCount }).from(games).where(eq(games.id, id)).get()).toEqual({
      phase: "playing",
      playerCount: 2,
    });

    const again = await listedAfterRestart(cookie, admin);
    expect(again.mine).toEqual([expect.objectContaining({ id, phase: "playing", players: 2 })]);
    expect(again.loaded).toBe(0);
  });
});
