import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { trackConnection, type Connection } from "../src/api.js";
import { browser, clock, drawInOrder, openApp, startServer } from "./harness.js";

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

/** A stand-in for the live connection's socket: the test says what happens to it. */
function fakeSocket() {
  const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  return {
    on(event: string, fn: (...args: never[]) => void) {
      handlers.set(event, [...(handlers.get(event) ?? []), fn as (...args: unknown[]) => void]);
    },
    fire(event: string, ...args: unknown[]) {
      for (const fn of handlers.get(event) ?? []) fn(...args);
    },
  };
}

describe("Whether the live connection is up", () => {
  afterEach(() => vi.useRealTimers());

  function tracked() {
    vi.useFakeTimers();
    const socket = fakeSocket();
    const said: Connection[] = [];
    const tracker = trackConnection(socket, (c) => said.push(c));
    return { socket, said, tracker };
  }

  it("says nothing while the first connection is made", () => {
    const { socket, said, tracker } = tracked();
    socket.fire("connect");
    tracker.gotGame();
    expect(said).toEqual([]);
  });

  it("says Reconnecting once a connection that was up drops, and connected once a fresh copy of the Game arrives", () => {
    const { socket, said, tracker } = tracked();
    socket.fire("connect");
    tracker.gotGame();

    socket.fire("disconnect", "transport close");
    expect(said).toEqual(["reconnecting"]);
    socket.fire("connect_error", new Error("xhr poll error"));
    socket.fire("connect");
    expect(said).toEqual(["reconnecting"]); // connected, but not yet up to date
    tracker.gotGame();
    expect(said).toEqual(["reconnecting", "connected"]);
  });

  it("says nothing when the page itself closes the connection", () => {
    const { socket, said } = tracked();
    socket.fire("connect");
    socket.fire("disconnect", "io client disconnect");
    expect(said).toEqual([]);
  });

  it("says Reconnecting when the first connection keeps failing past a short grace", () => {
    const { socket, said, tracker } = tracked();
    socket.fire("connect_error", new Error("xhr poll error"));
    vi.advanceTimersByTime(1000);
    expect(said).toEqual([]);
    socket.fire("connect_error", new Error("xhr poll error"));
    vi.advanceTimersByTime(5000);
    expect(said).toEqual(["reconnecting"]);

    socket.fire("connect");
    tracker.gotGame();
    expect(said).toEqual(["reconnecting", "connected"]);
  });

  it("doesn't flash Reconnecting when a slow first connection makes it within the grace", () => {
    const { socket, said, tracker } = tracked();
    socket.fire("connect_error", new Error("xhr poll error"));
    vi.advanceTimersByTime(1500);
    socket.fire("connect");
    tracker.gotGame();
    vi.advanceTimersByTime(10_000);
    expect(said).toEqual([]);
  });
});

describe("Reconnecting…, on every screen", () => {
  const pill = () => screen.queryByRole("status", { name: /connection/i });

  /** Opens a screen with its live connection's reports in the test's hands. */
  async function opened(who: "host" | "guest", path: (id: string) => string) {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "host" } });
    await host.command(id, { type: "AddPlayer", playerId: "ann", name: "Ann" });
    await host.command(id, { type: "StartGame" });
    const viewer = who === "host" ? host : browser(server.origin);
    let report: (c: Connection) => void = () => {};
    const watch = viewer.watch.bind(viewer);
    viewer.watch = (gameId, onGame, onMissing, onPosts, onStaff, onConnection) => {
      report = (c) => onConnection?.(c);
      return watch(gameId, onGame, onMissing, onPosts, onStaff, onConnection);
    };
    openApp(viewer, path(id));
    await screen.findAllByText(/ann/i);
    return { say: (c: Connection) => act(async () => report(c)) };
  }

  it.each([
    ["the big screen", "guest", (id: string) => `/games/${id}/screen`],
    ["a guest's phone", "guest", (id: string) => `/games/${id}`],
  ] as const)("shows on %s while the connection is down, and goes once it's back", async (_where, who, path) => {
    const { say } = await opened(who, path);
    expect(pill()).not.toBeInTheDocument();

    await say("reconnecting");
    expect(pill()).toHaveTextContent("Reconnecting…");

    await say("connected");
    await waitFor(() => expect(pill()).not.toBeInTheDocument());
  });

  it("is a loud bar on the Host's console, saying changes won't be saved, and goes once it's back", async () => {
    const bar = () => screen.queryByRole("alert", { name: /not connected/i });
    const { say } = await opened("host", (id) => `/games/${id}`);
    expect(bar()).not.toBeInTheDocument();

    await say("reconnecting");
    expect(bar()).toHaveTextContent(/no internet connection.*won't be saved/i);

    await say("connected");
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
  });

  it("says No connection on a guest's phone when the phone goes offline", async () => {
    await opened("guest", (id) => `/games/${id}`);

    await act(async () => window.dispatchEvent(new Event("offline")));
    expect(pill()).toHaveTextContent(/no connection/i);
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(pill()).not.toBeInTheDocument();
  });

  it("shows on the Host's console when the browser goes offline", async () => {
    const bar = () => screen.queryByRole("alert", { name: /not connected/i });
    await opened("host", (id) => `/games/${id}`);

    await act(async () => window.dispatchEvent(new Event("offline")));
    expect(bar()).toHaveTextContent(/no internet connection/i);
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(bar()).not.toBeInTheDocument();
  });
});
