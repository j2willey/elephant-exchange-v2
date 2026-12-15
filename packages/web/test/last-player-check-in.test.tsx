import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawInOrder, openApp, startServer } from "./harness.js";

afterEach(() => vi.unstubAllGlobals());

function screenWidth(wide: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: wide && query.includes("min-width"), media: query, addEventListener() {}, removeEventListener() {} }));
}

/**
 * Jim's party, 2026-12-14: two Turns at once near the end, and the last Player on the Roster was never up. They were
 * on the guest list (the Host gave their email), so they had to say on their phone that they'd brought their gift,
 * and never did: never drawn, nobody up, and End Game the only button. Ann and Bob play; Ned is on the guest list.
 */
async function lastOneNeverCheckedIn() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Family swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 2, maxSteals: 3, rosterMode: "host" } });
  await host.command(id, { type: "AddPlayer", playerId: "ann", name: "Ann" });
  await host.command(id, { type: "AddPlayer", playerId: "bob", name: "Bob" });
  await host.addGuest(id, "Ned", "ned@example.com");
  await host.command(id, { type: "StartGame" });
  await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Chia Pet" });
  await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" });
  const game = (await host.game(id))!;
  const ned = game.players.find((p) => p.name === "Ned")!.id;
  expect({ active: game.active, onDeck: game.onDeck, waiting: game.checkIn.waiting }).toEqual({ active: [], onDeck: [], waiting: [ned] });
  return { host, id, ned, user: userEvent.setup() };
}

describe("Someone hasn't checked in", () => {
  it("names them when the Host presses Start game, to call out and check in there", async () => {
    screenWidth(true);
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Family swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "host" } });
    await host.command(id, { type: "AddPlayer", playerId: "ann", name: "Ann" });
    await host.command(id, { type: "AddPlayer", playerId: "bob", name: "Bob" });
    await host.addGuest(id, "Sally", "sally@example.com");
    const user = userEvent.setup();
    openApp(host, `/games/${id}`);

    await user.click(await screen.findByRole("button", { name: /^start game$/i }));
    const asking = screen.getByRole("group", { name: /start anyway/i });
    const names = within(asking).getByRole("list", { name: /not checked in yet, before the start/i });
    expect(names).toHaveTextContent(/sally/i);
    await user.click(within(names).getByRole("button", { name: /check in sally/i }));
    await waitFor(async () => expect((await host.game(id))!.checkIn.waiting).toEqual([]));
  });

  it("stays at the top of the console during play, so the Host can ask again partway through", async () => {
    screenWidth(true);
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Family swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "host" } });
    for (const n of ["Ann", "Bob", "Cat"]) await host.command(id, { type: "AddPlayer", playerId: n.toLowerCase(), name: n });
    await host.addGuest(id, "Sally", "sally@example.com");
    await host.command(id, { type: "StartGame" });
    const user = userEvent.setup();
    openApp(host, `/games/${id}`);

    const note = await screen.findByRole("region", { name: /^not checked in$/i });
    expect(note).toHaveTextContent(/sally hasn't checked in yet, so won't be called/i);
    expect(screen.queryByRole("alert", { name: /nobody is up/i })).not.toBeInTheDocument();
    await user.click(within(note).getByRole("button", { name: /sally isn't playing/i }));
    await waitFor(() => expect(screen.queryByRole("region", { name: /^not checked in$/i })).not.toBeInTheDocument());
  });
});

describe("The last Player hasn't checked in, and nobody is up", () => {
  for (const wide of [true, false]) {
    it(`says so on the Host's ${wide ? "laptop" : "phone"} console, and Check in calls them up`, async () => {
      screenWidth(wide);
      const { host, id, ned, user } = await lastOneNeverCheckedIn();
      openApp(host, `/games/${id}`);

      const note = await screen.findByRole("alert", { name: /nobody is up/i });
      expect(note).toHaveTextContent(/nobody is up, but ned hasn't checked in yet/i);
      await user.click(within(note).getByRole("button", { name: /check in ned/i }));

      await waitFor(async () => expect((await host.game(id))!.active).toEqual([ned]));
      await waitFor(() => expect(screen.queryByRole("alert", { name: /nobody is up/i })).not.toBeInTheDocument());
    });
  }

  it("marks them in their row on the laptop, rather than a bare hourglass", async () => {
    screenWidth(true);
    const { host, id } = await lastOneNeverCheckedIn();
    openApp(host, `/games/${id}`);
    const row = await screen.findByRole("listitem", { name: /ned — not checked in/i });
    expect(within(row).getByText(/not checked in/i)).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: /check in ned/i })).toBeInTheDocument();
  });
});
