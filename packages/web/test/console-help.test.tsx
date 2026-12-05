import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawInOrder, openApp, startServer } from "./harness.js";

/** The laptop console: the test browser has no screen size of its own, so say it's wide. */
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width"), media: query, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => vi.unstubAllGlobals());

async function started(turnSeconds: number) {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "host", turnSeconds } });
  for (const name of ["Ann", "Bob"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
  await host.command(id, { type: "StartGame" });
  return { host, id };
}

describe("Help on the Host console", () => {
  it("says once that the turn timer is only a guide, with the way to Settings, until the Host says Got it", async () => {
    const { host, id } = await started(60);
    const user = userEvent.setup();
    openApp(host, `/games/${id}`);

    const note = await screen.findByRole("note", { name: /about the turn timer/i });
    expect(note).toHaveTextContent(/a guide only: nobody is skipped/i);
    expect(within(note).getByRole("link", { name: /change it in settings/i })).toHaveAttribute("href", `/games/${id}/settings`);
    await user.click(within(note).getByRole("button", { name: /got it/i }));
    expect(screen.queryByRole("note", { name: /about the turn timer/i })).not.toBeInTheDocument();

    cleanup();
    openApp(host, `/games/${id}`);
    await screen.findByRole("region", { name: /participants/i });
    expect(screen.queryByRole("note", { name: /about the turn timer/i })).not.toBeInTheDocument();
  });

  it("says nothing about a timer when there's none", async () => {
    const { host, id } = await started(0);
    openApp(host, `/games/${id}`);
    await screen.findByRole("region", { name: /participants/i });
    expect(screen.queryByRole("note", { name: /about the turn timer/i })).not.toBeInTheDocument();
  });

  it("says Open, Steal and Skip in words beside their emoji, so a first-time Host needn't learn the icons", async () => {
    const { host, id } = await started(0);
    openApp(host, `/games/${id}`);
    expect(await screen.findByRole("button", { name: /open a gift for ann/i })).toHaveTextContent(/🎁\s*open/i);
    expect(screen.getByRole("button", { name: /steal for ann/i })).toHaveTextContent(/😈\s*steal/i);
    expect(screen.getByRole("button", { name: /skip ann/i })).toHaveTextContent(/⤵\s*skip/i);
  });

  it("offers the Host a place in the Game as optional: bringing a gift too?", async () => {
    const server = await startServer();
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Swap", options: { ...RECOMMENDED_OPTIONS, rosterMode: "self" } });
    openApp(host, `/games/${id}`);
    expect(await screen.findByRole("heading", { name: /bringing a gift too\? add yourself as a player/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add me as a player/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /join as a player/i })).not.toBeInTheDocument();
  });
});
