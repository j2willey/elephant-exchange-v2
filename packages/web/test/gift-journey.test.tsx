import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browser, drawInOrder, openApp, startServer } from "./harness.js";

/** Ann opened Socks and Bob opened a Mug; Cat stole the Socks from Ann. */
async function stolen(maxSteals = 3) {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Troop swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals } });
  for (const name of ["Ann", "Bob", "Cat", "Dot"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
  await host.command(id, { type: "StartGame" });
  await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
  await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
  await host.command(id, { type: "Steal", playerId: "cat", giftId: "socks" });
  return { ...server, host, id };
}

const journeyOf = (row: HTMLElement) => within(row).queryByRole("group", { name: /journey/i });

describe("A Gift's journey on a guest's phone", () => {
  it("shows who's had a Gift once it's changed hands", async () => {
    const { origin, id } = await stolen();
    openApp(browser(origin), `/games/${id}`);

    const socks = await screen.findByRole("listitem", { name: "Socks" });
    await waitFor(() => expect(journeyOf(socks)).toHaveTextContent("Opened by Ann → Stolen by Cat"));
    expect(journeyOf(socks)).toHaveTextContent(/journey \(2 hands\)/i);
    expect(journeyOf(screen.getByRole("listitem", { name: "Mug" }))).not.toBeInTheDocument();
  });

  it("ends with Frozen once it can't be stolen again", async () => {
    const { origin, id } = await stolen(1);
    openApp(browser(origin), `/games/${id}`);

    const socks = await screen.findByRole("listitem", { name: "Socks" });
    expect(journeyOf(socks)).toHaveTextContent("Opened by Ann → Stolen by Cat → ❄️ Frozen");
  });
});

describe("A Gift's journey in the laptop's Gift Tracker", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows once a Gift has changed hands", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width"), media: query, addEventListener() {}, removeEventListener() {} }));
    const { host, id } = await stolen();
    openApp(host, `/games/${id}`);

    const tracker = await screen.findByRole("region", { name: /gift tracker/i });
    const socks = await within(tracker).findByRole("listitem", { name: "Socks" });
    expect(journeyOf(socks)).toHaveTextContent("Opened by Ann → Stolen by Cat");
    expect(journeyOf(within(tracker).getByRole("listitem", { name: "Mug" }))).not.toBeInTheDocument();
  });
});
