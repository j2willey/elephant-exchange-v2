import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { isTourGame, rememberTourGame } from "../src/demo-scripts/leftovers.js";
import { createRunner } from "../src/demo-scripts/runner.js";
import { SCRIPTS } from "../src/demo-scripts/scripts.js";
import { openApp, startServer } from "./harness.js";

const script = SCRIPTS["host-quick"]!;

beforeEach(() => localStorage.clear());

/** The guided tour's Games: they were turning up in Your Games as "Holiday Swap" after the tab was closed. */
describe("The guided tour's Games in Your Games", () => {
  it("hides a tour's Game from Your Games while it's being shown", async () => {
    const { signedIn } = await startServer();
    const api = await signedIn("host@example.com");
    await api.createGame({ name: "Office party", options: { ...RECOMMENDED_OPTIONS } });
    const runner = createRunner(api, script);
    await runner.show(1);
    expect(isTourGame(runner.gameId()!)).toBe(true);

    openApp(api);
    const mine = await screen.findByRole("list", { name: /your games/i });
    expect(within(mine).getByText("Office party")).toBeInTheDocument();
    expect(within(mine).queryByText(script.game.name)).not.toBeInTheDocument();
    // Still there for the tour that's showing it (another tab, say).
    expect(await api.game(runner.gameId()!)).toBeDefined();
  });

  it("deletes one left behind for an hour, even mid-swap, and forgets it", async () => {
    const { signedIn } = await startServer();
    const api = await signedIn("host@example.com");
    const runner = createRunner(api, script);
    await runner.show(3); // started: under way, which can't be deleted without ending it first
    const id = runner.gameId()!;
    rememberTourGame(id, Date.now() - 2 * 60 * 60_000);

    openApp(api);
    await screen.findByText(/you haven't run any games yet/i);
    await waitFor(async () => expect(await api.game(id)).toBeUndefined());
    await waitFor(() => expect(isTourGame(id)).toBe(false));
  });

  it("is forgotten once the tour deletes it on the way out", async () => {
    const { signedIn } = await startServer();
    const api = await signedIn("host@example.com");
    const runner = createRunner(api, script);
    await runner.show(0);
    const id = runner.gameId()!;
    await runner.dispose();
    expect(isTourGame(id)).toBe(false);
  });
});
