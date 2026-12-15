import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Api } from "../src/api.js";
import { browser, drawInOrder, onTab, openApp, startServer } from "./harness.js";

/** A Host-entered Game under way, with a Post in the Chat. */
async function underway() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Troop swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "host" } });
  for (const name of ["Ann", "Bob"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
  await host.command(id, { type: "StartGame" });
  expect(await host.post(id, { text: "Welcome, everyone!", name: "Host" })).toBe("posted");
  return { ...server, host, id, user: userEvent.setup() };
}

const nudge = () => screen.queryByRole("button", { name: /join in/i });

describe("The Chat, for someone who's just watching", () => {
  it("says how to join in to react, reply or post, and takes them there", async () => {
    const { origin, id, user } = await underway();
    openApp(browser(origin), `/games/${id}`);
    await onTab(/chat/i);
    await screen.findByText("Welcome, everyone!");

    expect(await screen.findByText(/want to react, reply or post\?/i)).toBeInTheDocument();
    await user.click(nudge()!);

    expect(await screen.findByRole("tab", { name: /^players$/i })).toHaveAttribute("aria-selected", "true");
  });

  it("isn't there for someone signed in", async () => {
    const { signedIn, id } = await underway();
    const gus = await signedIn("gus@example.com");
    openApp(gus, `/games/${id}`);
    await onTab(/chat/i);
    await screen.findByText("Welcome, everyone!");

    expect(await within(screen.getByRole("feed", { name: "Chat" })).findByRole("button", { name: /^reply$/i })).toBeInTheDocument();
    expect(nudge()).not.toBeInTheDocument();
    expect(screen.queryByText(/want to react, reply or post\?/i)).not.toBeInTheDocument();
  });

  it("isn't on the big screen, which only watches", async () => {
    const { origin, id } = await underway();
    openApp(browser(origin), `/games/${id}/screen`);
    await screen.findByText("Welcome, everyone!");

    expect(nudge()).not.toBeInTheDocument();
    expect(screen.queryByText(/want to react, reply or post\?/i)).not.toBeInTheDocument();
  });
});

/**
 * Opens a phone signed in as this person, on their You tab, once its live connection is up (it has had a copy of the
 * Game over it): an event sent before then would never reach it, as it wouldn't a real phone that wasn't open yet.
 */
async function watching(phone: Api, id: string) {
  let copies = 0;
  const watch = phone.watch.bind(phone);
  phone.watch = (gameId, onGame, ...rest) => watch(gameId, (g) => (onGame(g), copies++), ...rest);
  openApp(phone, `/games/${id}`);
  await onTab(/^players$/i);
  await screen.findByRole("tab", { name: /^players$/i });
  await expect.poll(() => copies).toBeGreaterThan(0);
}

describe("A signed-in Guest already watching, when the Host puts their email on the guest list", () => {
  it("becomes that Player at once, without reloading, when the Host adds them with it", async () => {
    const { signedIn, host, id } = await underway();
    const gus = await signedIn("gus@example.com");
    await watching(gus, id);
    expect(screen.queryByText(/you're playing as/i)).not.toBeInTheDocument();

    expect(await host.addGuest(id, "Gus", "gus@example.com")).toEqual({ ok: true });

    expect(await screen.findByText(/you're playing as gus/i)).toBeInTheDocument();
  });

  it("becomes that Player at once when the Host gives a Player already on the Roster their email", async () => {
    const { signedIn, host, id } = await underway();
    const ann = await signedIn("ann@example.com");
    await watching(ann, id);

    expect(await host.setPlayerEmail(id, "ann", "ann@example.com")).toEqual({ ok: true });

    await waitFor(() => expect(screen.getByText(/you're playing as ann/i)).toBeInTheDocument());
  });
});
