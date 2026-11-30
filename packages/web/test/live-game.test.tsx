import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { act, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { clock, drawInOrder, openApp, startServer } from "./harness.js";

describe("A Game kept current on a screen", () => {
  it.each([
    ["a moment after", true],
    ["in the same millisecond as", false],
  ])("isn't taken back by its first load answering late, when a setting changed %s it was sent", async (_when, moment) => {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "host" } });

    // The page's first load is answered at once, but its answer only reaches the page when let through.
    let letThrough = () => {};
    const held = new Promise<void>((resolve) => (letThrough = resolve));
    const load = host.game.bind(host);
    host.game = (gameId) => load(gameId).then(async (copy) => (await held, copy));
    // And note the names the live connection's copies bring.
    const names: string[] = [];
    const watch = host.watch.bind(host);
    host.watch = (gameId, onGame, ...rest) => watch(gameId, (g) => (onGame(g), names.push(g.name)), ...rest);

    openApp(host, `/games/${id}`);
    await expect.poll(() => names.length).toBeGreaterThan(0);

    // A moment later a setting changes (which doesn't raise the version, as a Pick does), and a live copy brings it.
    if (moment) clock.advance(1);
    await host.setGameOptions(id, { name: "OA Holiday Party" });
    await expect.poll(() => names).toContain("OA Holiday Party");

    // Now the first load's answer, from before the change, arrives: the newer live copy is the one shown.
    await act(async () => letThrough());
    expect(await screen.findByRole("heading", { name: "OA Holiday Party" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Party" })).not.toBeInTheDocument();
  });
});

describe("A Host opening their Game", () => {
  it("never sees the guests' page first, even when the live copy comes before the page knows who they are", async () => {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "host" } });
    let letThrough = () => {};
    const held = new Promise<void>((resolve) => (letThrough = resolve));
    const load = host.game.bind(host);
    host.game = (gameId) => load(gameId).then(async (copy) => (await held, copy));
    let copies = 0;
    const watch = host.watch.bind(host);
    host.watch = (gameId, onGame, ...rest) => watch(gameId, (g) => (onGame(g), copies++), ...rest);

    openApp(host, `/games/${id}`);
    await expect.poll(() => copies).toBeGreaterThan(0);
    expect(screen.queryByRole("tablist", { name: "Game" })).not.toBeInTheDocument(); // the guests' tab bar
    expect(screen.getByText(/loading/i)).toBeInTheDocument();

    await act(async () => letThrough());
    expect(await screen.findByLabelText(/player's name/i)).toBeInTheDocument(); // the Host's Add player
    expect(screen.queryByRole("tablist", { name: "Game" })).not.toBeInTheDocument();
  });

  it("gets there when the first load fails, by trying again", async () => {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "host" } });
    let tries = 0;
    const load = host.game.bind(host);
    host.game = (gameId) => (++tries <= 2 ? Promise.reject(new Error("loading the Game failed: 502")) : load(gameId));

    openApp(host, `/games/${id}`);
    expect(await screen.findByLabelText(/player's name/i, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(tries).toBeGreaterThan(2); // StrictMode loads twice as the page opens: both fail
  });
});
