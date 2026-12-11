import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clock, drawInOrder, openApp, startServer } from "./harness.js";

/** A laptop wide enough for the two-column Host console, or a phone. */
function screenWidth(wide: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: wide && query.includes("min-width"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
}
afterEach(() => vi.unstubAllGlobals());

/** A Self sign-up Game made for later: Ann, Bob and Cat signed up ahead from the link; only Ann has checked in. */
async function laterSwap() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Holiday lunch", later: true, options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
  const [ann, bob, cat] = await Promise.all(["ann", "bob", "cat"].map((n) => server.signedIn(`${n}@example.com`)));
  await ann!.join(id, "Ann");
  await bob!.join(id, "Bob");
  await cat!.join(id, "Cat");
  await host.openCheckIn(id);
  await ann!.checkIn(id, true);
  return { ...server, host, ann: ann!, bob: bob!, cat: cat!, id };
}

/** A Game made for right now: Ann signed up on her phone; Bob and Cat are on the Host's guest list and haven't confirmed. */
async function rightNowGuestList() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Office swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
  const ann = await server.signedIn("ann@example.com");
  await ann.join(id, "Ann");
  await host.addGuest(id, "Bob", "bob@example.com");
  await host.addGuest(id, "Cat", "cat@example.com");
  const bob = await server.signedIn("bob@example.com");
  return { ...server, host, ann, bob, id };
}

async function hosting(maxSteals = 1, players = ["Ann", "Bob", "Cat"]) {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Acme Holiday Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals } });
  for (const name of players) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
  return { ...server, host, id };
}

const pacing = () => screen.queryByRole("note", { name: /pacing/i });
const pacingSays = (text: string | RegExp) => waitFor(() => expect(pacing()).toHaveTextContent(text));

for (const [console, wide] of [
  ["laptop", true],
  ["phone", false],
] as const) {
  describe(`The pacing strip on the Host's ${console} console`, () => {
    beforeEach(() => screenWidth(wide));

    it("isn't there before the Game starts", async () => {
      const { host, id } = await hosting();
      openApp(host, `/games/${id}`);
      await screen.findAllByText(/ann/i);

      expect(pacing()).not.toBeInTheDocument();
    });

    it("counts Turns, Picks and Frozen Gifts as they happen", async () => {
      const { host, id } = await hosting();
      await host.command(id, { type: "StartGame" });
      openApp(host, `/games/${id}`);
      await pacingSays("Turn 1 of 3 · 0 picks · 0 frozen · 0 min");

      await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "mug", name: "Mug" });
      await pacingSays("Turn 2 of 3 · 1 pick · 0 frozen");

      await host.command(id, { type: "Steal", playerId: "bob", giftId: "mug" }); // Frozen at once: 1 steal allowed
      await pacingSays("Turn 2 of 3 · 2 picks · 1 frozen");
    });

    it("shows the minutes since the start, by the server's clock", async () => {
      const { host, id } = await hosting();
      await host.command(id, { type: "StartGame" });
      openApp(host, `/games/${id}`);
      await pacingSays(/· 0 min$/);

      clock.advance(32 * 60 + 10);
      await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "mug", name: "Mug" });

      await pacingSays(/· 32 min$/);
    });

    it("leaves out Frozen Gifts in a Game with no steals", async () => {
      const { host, id } = await hosting(0);
      await host.command(id, { type: "StartGame" });
      openApp(host, `/games/${id}`);

      await pacingSays("Turn 1 of 3 · 0 picks · 0 min");
      expect(pacing()).not.toHaveTextContent(/frozen/i);
    });

    it("counts only the Players who checked in, in a Game made for later, and adds a late check-in", async () => {
      const { host, bob, id } = await laterSwap();
      expect((await host.game(id))!.checkIn.waiting).toHaveLength(2);
      await host.command(id, { type: "StartGame" });
      openApp(host, `/games/${id}`);
      await pacingSays("Turn 1 of 1 · 0 picks · 0 frozen · 0 min");

      await bob.checkIn(id, true);
      await pacingSays("Turn 1 of 2 · 0 picks");
    });

    it("counts only the guest-list Players who confirmed, in a Game made for right now", async () => {
      const { host, bob, id } = await rightNowGuestList();
      expect((await host.game(id))!.checkIn.waiting).toHaveLength(2);
      await host.command(id, { type: "StartGame" });
      openApp(host, `/games/${id}`);
      await pacingSays("Turn 1 of 1 · 0 picks · 0 frozen · 0 min");

      await bob.checkIn(id, true);
      await pacingSays("Turn 1 of 2 · 0 picks");
    });

    it("says Final Round in place of the Turn, and goes once the Game is over", async () => {
      const { host, id } = await hosting(3, ["Ann", "Bob"]);
      await host.command(id, { type: "StartGame" });
      await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
      await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
      await host.command(id, { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 });
      openApp(host, `/games/${id}`);

      await pacingSays("Final Round · 2 picks · 0 frozen · 0 min");

      await host.command(id, { type: "EndGame" });
      await waitFor(() => expect(pacing()).not.toBeInTheDocument());
    });
  });
}
