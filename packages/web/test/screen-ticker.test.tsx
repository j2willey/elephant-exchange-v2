import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browser, drawInOrder, openApp, startServer } from "./harness.js";

/** A started Game (Players drawn in the order added) with nothing opened yet. */
async function started(maxSteals = 3, players = ["Ann", "Bob", "Cat"]) {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Acme Holiday Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals } });
  for (const name of players) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
  await host.command(id, { type: "StartGame" });
  return { ...server, host, id };
}

const onTheScreen = async (origin: string, id: string) => {
  openApp(browser(origin), `/games/${id}/screen`);
  await screen.findByText(/up now/i);
};
const callout = () => screen.queryByRole("status", { name: /what just happened/i });
const calloutSays = (text: string | RegExp) => waitFor(() => expect(callout()).toHaveTextContent(text));

afterEach(() => vi.useRealTimers());

describe("What just happened, on the big screen", () => {
  it("says nothing about Picks made before the screen was opened", async () => {
    const { origin, host, id } = await started();
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Espresso Machine" });
    await onTheScreen(origin, id);

    await screen.findByRole("list", { name: /^gifts$/i });
    expect(callout()).not.toBeInTheDocument();
  });

  it("calls out a Gift just opened", async () => {
    const { origin, host, id } = await started();
    await onTheScreen(origin, id);

    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Espresso Machine" });

    await calloutSays("🎁 Ann opened Espresso Machine");
  });

  it("calls out a Gift opened without a name, and names it once the Host does", async () => {
    const { origin, host, id } = await started();
    await onTheScreen(origin, id);

    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "" });
    await calloutSays("🎁 Ann opened a gift");

    await host.command(id, { type: "DescribeGift", giftId: "g1", name: "Espresso Machine", description: "" });
    await calloutSays("🎁 Ann opened Espresso Machine");
  });

  it("calls out a Steal, with the Gift's Steals so far", async () => {
    const { origin, host, id } = await started();
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Yeti Tumbler" });
    await onTheScreen(origin, id);

    await host.command(id, { type: "Steal", playerId: "bob", giftId: "g1" });

    await calloutSays("😈 Bob stole Yeti Tumbler from Ann (1/3 steals)");
  });

  it("calls out the Steal that Freezes a Gift", async () => {
    const { origin, host, id } = await started(1);
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Yeti Tumbler" });
    await onTheScreen(origin, id);

    await host.command(id, { type: "Steal", playerId: "bob", giftId: "g1" });

    await calloutSays("❄️ Yeti Tumbler is FROZEN with Bob!");
  });

  it("calls out a Returned Gift taken from the table in the Final Round", async () => {
    const { origin, host, id } = await started();
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" });
    await host.command(id, { type: "OpenGift", playerId: "cat", giftId: "g3", name: "Mug" });
    await host.command(id, { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 });
    await host.command(id, { type: "Steal", playerId: "ann", giftId: "g3" }); // Ann's Socks go back on the table
    await onTheScreen(origin, id);

    await host.command(id, { type: "TakeReturnedGift", playerId: "cat", giftId: "g1" });

    await calloutSays("🎁 Cat took Socks from the table");
  });

  it("goes as soon as the Pick is undone", async () => {
    const { origin, host, id } = await started();
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Yeti Tumbler" });
    await onTheScreen(origin, id);
    await host.command(id, { type: "Steal", playerId: "bob", giftId: "g1" });
    await calloutSays(/bob stole yeti tumbler/i);

    await host.command(id, { type: "Undo" });

    await waitFor(() => expect(callout()).not.toBeInTheDocument());
  });

  it("stays up through a Skip that doesn't change the Pick", async () => {
    const { origin, host, id } = await started(3, ["Ann", "Bob", "Cat", "Dan"]);
    await onTheScreen(origin, id);
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Espresso Machine" });
    await calloutSays(/ann opened espresso machine/i);

    await host.command(id, { type: "Skip", playerId: "bob" });
    await waitFor(() => expect(screen.getByText(/up now/i).nextElementSibling).toHaveTextContent(/cat/i));

    expect(callout()).toHaveTextContent(/ann opened espresso machine/i);
  });

  it("goes by itself after a few seconds", async () => {
    const { origin, host, id } = await started();
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    await onTheScreen(origin, id);
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Espresso Machine" });
    await calloutSays(/ann opened espresso machine/i);

    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(callout()).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(3500));

    await waitFor(() => expect(callout()).not.toBeInTheDocument());
  });
});

describe("The Gift just picked, lit up on the Gift Board", () => {
  const board = () => within(screen.getByRole("list", { name: /^gifts$/i }));
  const row = (name: string) => board().getByRole("listitem", { name });
  const lit = () => screen.queryAllByRole("listitem").filter((li) => li.dataset.spotlight === "true");

  it("lights up a Gift just opened, while What just happened is up", async () => {
    const { origin, host, id } = await started();
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    await onTheScreen(origin, id);
    await screen.findByRole("list", { name: /^gifts$/i });
    expect(lit()).toHaveLength(0);

    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "g2", name: "Lava Lamp" });

    await waitFor(() => expect(row("Lava Lamp")).toHaveAttribute("data-spotlight", "true"));
    expect(row("Lava Lamp")).toHaveClass("spotlight");
    expect(row("Socks")).not.toHaveAttribute("data-spotlight");
  });

  it("lights up a Gift just stolen, and lets go when the Pick is undone", async () => {
    const { origin, host, id } = await started();
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Yeti Tumbler" });
    await onTheScreen(origin, id);

    await host.command(id, { type: "Steal", playerId: "bob", giftId: "g1" });
    await waitFor(() => expect(row("Yeti Tumbler")).toHaveAttribute("data-spotlight", "true"));

    await host.command(id, { type: "Undo" });
    await waitFor(() => expect(lit()).toHaveLength(0));
  });

  it("lets go after a few seconds, with What just happened", async () => {
    const { origin, host, id } = await started();
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    await onTheScreen(origin, id);
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Espresso Machine" });
    await waitFor(() => expect(row("Espresso Machine")).toHaveAttribute("data-spotlight", "true"));

    await act(() => vi.advanceTimersByTimeAsync(6500));

    await waitFor(() => expect(lit()).toHaveLength(0));
    expect(callout()).not.toBeInTheDocument();
  });
});
