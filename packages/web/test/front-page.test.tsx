import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browser, drawInOrder, openApp, startServer } from "./harness.js";

beforeEach(() => vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width"), media: query, addEventListener() {}, removeEventListener() {} })));
afterEach(() => vi.unstubAllGlobals());

/** A real party played to the end: four Players open a Gift each, and the second one up steals the first. */
async function playedParty() {
  const server = await startServer({ draw: drawInOrder, adminEmails: ["boss@example.org"] });
  const host = await server.signedIn("ann@example.org");
  const id = await host.createGame({ name: "Office party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });
  for (const p of ["a", "b", "c", "d"]) await host.command(id, { type: "AddPlayer", playerId: p, name: p.toUpperCase() });
  await host.command(id, { type: "StartGame" });
  await host.command(id, { type: "OpenGift", playerId: "a", giftId: "g1", name: "Mug" });
  await host.command(id, { type: "Steal", playerId: "b", giftId: "g1" });
  await host.command(id, { type: "OpenGift", playerId: "a", giftId: "g2", name: "Socks" });
  await host.command(id, { type: "OpenGift", playerId: "c", giftId: "g3", name: "Lamp" });
  await host.command(id, { type: "OpenGift", playerId: "d", giftId: "g4", name: "Book" });
  await host.command(id, { type: "EndGame" });
  return { ...server, host, id, user: userEvent.setup() };
}

describe("The front page's swap counter", () => {
  it("stays hidden until the admin switches it on, then shows swaps, steals and players", async () => {
    const { signedIn, origin, user } = await playedParty();

    openApp(browser(origin));
    await screen.findByRole("region", { name: /how it works/i });
    expect(screen.queryByRole("region", { name: /swaps played so far/i })).not.toBeInTheDocument();

    const admin = await signedIn("boss@example.org");
    openApp(admin, "/admin");
    const switches = await screen.findByRole("region", { name: /front page/i });
    expect(switches).toHaveTextContent(/1 gift swap played · 1 steal · 4 players/i);
    const counter = within(switches).getByRole("checkbox", { name: /show the swap counter/i });
    expect(counter).not.toBeChecked();
    await user.click(counter);
    await waitFor(() => expect(counter).toBeChecked());

    openApp(browser(origin));
    const strip = await screen.findByRole("region", { name: /swaps played so far/i });
    expect(within(strip).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1 gift swap played", "1 steal", "4 players"]);
  });
});
