import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawInOrder, onTab, openApp, startServer } from "./harness.js";

/** Phone-sized: the test browser has no screen size of its own. */
beforeEach(() =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })),
);
afterEach(() => vi.unstubAllGlobals());

/** A Self sign-up Game made for right now: Ann signed up on her phone; Bob is on the Host's guest list. */
async function rightNow() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Office swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
  const ann = await server.signedIn("ann@example.com");
  await ann.join(id, "Ann");
  await host.addGuest(id, "Bob", "bob@example.com");
  const bob = await server.signedIn("bob@example.com");
  return { ...server, host, ann, bob, id, user: userEvent.setup() };
}

describe("A Player on the Host's guest list", () => {
  it("confirms on their phone that they brought their gift, even in a Game made for right now", async () => {
    const { bob, host, id, user } = await rightNow();
    openApp(bob, `/games/${id}`);
    const ask = await screen.findByRole("region", { name: /check in/i });
    expect(within(ask).getByRole("heading", { name: /did you bring your gift today/i })).toBeInTheDocument();
    await user.click(within(ask).getByRole("button", { name: /yes, i'm playing/i }));
    await waitFor(async () => expect((await host.game(id))!.checkIn.waiting).toEqual([]));
  });
});

describe("Not playing after all", () => {
  it("lets a Player take themselves off the Players, and the Host sees a note until they say OK", async () => {
    const { ann, host, id, user } = await rightNow();
    const phone = openApp(ann, `/games/${id}`);
    await onTab(/^players$/i);
    await user.click(await screen.findByRole("button", { name: /not playing after all/i }));
    await user.click(screen.getByRole("button", { name: /yes, i'll watch/i }));
    expect(await screen.findByText(/you're posting as ann/i)).toBeInTheDocument();
    await waitFor(async () => expect((await host.game(id))!.players.map((p) => p.name)).toEqual(["Bob"]));
    phone.unmount();

    openApp(host, `/games/${id}`);
    const note = await screen.findByRole("region", { name: /left the players/i });
    expect(within(note).getByText(/isn't playing after all/i)).toBeInTheDocument();
    await user.click(within(note).getByRole("button", { name: /ok/i }));
    await waitFor(() => expect(screen.queryByRole("region", { name: /left the players/i })).not.toBeInTheDocument());
  });

  it("isn't offered while it's their own Turn", async () => {
    const { host, signedIn, id } = await rightNow();
    const dan = await signedIn("dan@example.com");
    await dan.join(id, "Dan");
    await host.command(id, { type: "StartGame" });
    const game = await host.game(id);
    const up = game!.active[0]!;
    const phone = up === game!.players.find((p) => p.name === "Ann")!.id ? "ann@example.com" : "dan@example.com";
    openApp(await signedIn(phone), `/games/${id}`);
    await onTab(/^players$/i);
    await screen.findByText(/you're playing as/i);
    expect(screen.queryByRole("button", { name: /not playing after all/i })).not.toBeInTheDocument();
  });
});

describe("Call next", () => {
  it("lets the Host put someone who has to leave early up next, ahead of the random draw", async () => {
    const { host, id, user } = await rightNow();
    for (const name of ["Cat", "Dot", "Eve"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
    await host.command(id, { type: "StartGame" });
    openApp(host, `/games/${id}`);
    expect(await screen.findByText(/drawn at random from those not called yet/i)).toBeInTheDocument();
    const game = (await host.game(id))!;
    const later = game.players.find((p) => !game.active.includes(p.id) && !game.onDeck.includes(p.id) && !game.checkIn.waiting.includes(p.id))!;
    await user.click(await screen.findByRole("button", { name: `Call ${later.name} next` }));
    await user.click(await screen.findByRole("button", { name: /yes, call next/i }));
    await waitFor(async () => expect((await host.game(id))!.onDeck[0]).toBe(later.id));
  });
});
