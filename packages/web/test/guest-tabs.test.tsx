import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browser, drawInOrder, openApp, startServer } from "./harness.js";

/** A Self sign-up Game under way: Ann opened Socks, so Bob is up. */
async function underway() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Troop swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
  for (const name of ["Ann", "Bob", "Cat"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
  await host.command(id, { type: "StartGame" });
  await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
  return { ...server, host, id, user: userEvent.setup() };
}

const tab = (name: RegExp) => screen.findByRole("tab", { name });

describe("A guest's phone", () => {
  it("opens on the Gifts, with a tab bar for the rest and none of the Host's links", async () => {
    const { origin, id } = await underway();
    openApp(browser(origin), `/games/${id}`);

    expect(await tab(/gifts/i)).toHaveAttribute("aria-selected", "true");
    for (const name of [/^players$/i, /chat/i, /invite/i]) expect(await tab(name)).toHaveAttribute("aria-selected", "false");
    // Posting is from the Chat, so it has no tab of its own.
    expect(screen.queryByRole("tab", { name: /post/i })).not.toBeInTheDocument();
    expect(await screen.findByRole("listitem", { name: "Socks" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Troop swap" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /scoreboard|link for guests|settings/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("feed")).not.toBeInTheDocument();
  });

  it("keeps who's up and who's on deck in a bar at the top, on one row when 1 or 2 take a turn at once", async () => {
    const { origin, id } = await underway();
    openApp(browser(origin), `/games/${id}`);

    const bar = await screen.findByRole("status", { name: /who's up/i });
    // Ann opened her Gift, so it's Bob's turn.
    await waitFor(() => expect(bar).toHaveTextContent(/up now:\s*bob\s*·\s*on deck \(up next\):\s*cat/i));
    expect(within(bar).getAllByRole("paragraph")).toHaveLength(1);
  });

  it("puts them on two rows, names separated by commas, when 3 or more take a turn at once", async () => {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Big swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 3, maxSteals: 3, rosterMode: "self" } });
    for (const name of ["Ann", "Bob", "Cat", "Dot", "Eve"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
    await host.command(id, { type: "StartGame" });
    openApp(browser(server.origin), `/games/${id}`);

    const bar = await screen.findByRole("status", { name: /who's up/i });
    await waitFor(() => expect(within(bar).getAllByRole("paragraph")).toHaveLength(2));
    const [up, deck] = within(bar).getAllByRole("paragraph");
    expect(up).toHaveTextContent(/up now:\s*ann, bob, cat/i);
    expect(deck).toHaveTextContent(/on deck \(up next\):\s*dot, eve/i);
  });

  it("says the Game hasn't started yet, before it has", async () => {
    const server = await startServer();
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
    openApp(browser(server.origin), `/games/${id}`);

    expect(await screen.findByRole("status", { name: /who's up/i })).toHaveTextContent(/waiting for the host to start/i);
  });

  it("offers sign-in under You to someone signed out", async () => {
    const { origin, id, user } = await underway();
    openApp(browser(origin), `/games/${id}`);

    await user.click(await tab(/^players$/i));

    const form = await screen.findByRole("form", { name: /join this game/i });
    expect(within(form).getByLabelText(/email/i)).toBeInTheDocument();
    expect(within(form).getByRole("button", { name: /email me a link/i })).toBeInTheDocument();
  });

  it("lets someone signed in join under You, then shows who they are and the Players", async () => {
    const { signedIn, id, user } = await underway();
    openApp(await signedIn("gus@example.com"), `/games/${id}`);

    await user.click(await tab(/^players$/i));

    const join = await screen.findByRole("form", { name: /playing or watching/i });
    await user.type(await within(join).findByLabelText(/your name/i), "Gus");
    await user.click(within(join).getByRole("radio", { name: /playing/i }));
    await user.click(within(join).getByRole("checkbox", { name: /i brought a wrapped gift/i }));
    await user.click(within(join).getByRole("button", { name: /join as a player/i }));
    expect(await screen.findByText(/you're playing as gus/i)).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: /players/i })).getByText("Cat")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /undo|skip|open gift/i })).not.toBeInTheDocument();
  });

  it("tells a Player when it's their turn", async () => {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Troop swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
    const dee = await server.signedIn("dee@example.com");
    await dee.join(id, "Dee"); // first on the roster, so drawn first
    await host.command(id, { type: "AddPlayer", playerId: "ann", name: "Ann" });
    await host.command(id, { type: "StartGame" });
    openApp(dee, `/games/${id}`);

    await userEvent.setup().click(await tab(/^players$/i));

    expect(await screen.findByText("It's your turn!")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: /who's up/i })).toHaveClass("mine");
  });

  it("shows a Player the Gift they're holding", async () => {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Troop swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
    const dee = await server.signedIn("dee@example.com");
    await dee.join(id, "Dee");
    const deeId = (await host.game(id))!.players[0]!.id;
    for (const name of ["Ann", "Bob"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: deeId, giftId: "mug", name: "Mug" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
    openApp(dee, `/games/${id}`);

    await userEvent.setup().click(await tab(/^players$/i));

    expect(await screen.findByText(/you're holding:?\s*mug/i)).toBeInTheDocument();
  });

  it("posts from the Chat's Write a Post, then shows the Feed with the newest Post", async () => {
    const { signedIn, id, user } = await underway();
    openApp(await signedIn("gus@example.com"), `/games/${id}`);

    await user.click(await tab(/chat/i));
    await user.click(await screen.findByRole("button", { name: /write a post/i }));
    // Still the Chat, while writing.
    expect(await tab(/chat/i)).toHaveAttribute("aria-selected", "true");
    const form = await screen.findByRole("form", { name: /post to the chat/i });
    await user.type(within(form).getByLabelText(/your name/i), "Gus");
    await user.type(within(form).getByLabelText(/what's happening/i), "Nice socks!");
    await user.click(within(form).getByRole("button", { name: /^post$/i }));

    expect(await tab(/chat/i)).toHaveAttribute("aria-selected", "true");
    expect(await within(screen.getByRole("feed")).findByText("Nice socks!")).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: /post to the chat/i })).not.toBeInTheDocument();
  });

  it("goes back to the Gifts when the Game ends, where the Worst Gift Vote is", async () => {
    const { signedIn, host, id, user } = await underway();
    openApp(await signedIn("gus@example.com"), `/games/${id}`);
    await user.click(await tab(/chat/i));
    await screen.findByRole("feed");

    await host.command(id, { type: "EndGame" });
    await host.setVoteStatus(id, "open");

    await waitFor(async () => expect(await tab(/gifts/i)).toHaveAttribute("aria-selected", "true"));
    expect(await screen.findByRole("list", { name: /vote for the worst gift/i })).toBeInTheDocument();
  });
});

describe("The Invite tab on a guest's phone", () => {
  it("shows the Game's QR code and link, for someone else in the room to scan", async () => {
    const { origin, id, user } = await underway();
    openApp(browser(origin), `/games/${id}`);

    await user.click(await tab(/invite/i));

    const invite = await screen.findByRole("region", { name: /invite/i });
    expect(within(invite).getByText(/inviting people to/i)).toBeInTheDocument();
    expect(within(invite).getByRole("heading", { name: "Troop swap" })).toBeInTheDocument();
    expect(await within(invite).findByRole("img", { name: /qr code to join this game/i })).toHaveAttribute("src", expect.stringMatching(/^data:image\/svg\+xml/));
    expect(within(invite).getByText(`${window.location.origin}/games/${id}`)).toBeInTheDocument();
    expect(within(invite).getByRole("button", { name: /share link/i })).toBeInTheDocument();
  });

  it("is gone once the Game is over", async () => {
    const { signedIn, host, id, user } = await underway();
    openApp(await signedIn("gus@example.com"), `/games/${id}`);
    await user.click(await tab(/invite/i));
    await screen.findByRole("region", { name: /invite/i });

    await host.command(id, { type: "EndGame" });

    await waitFor(() => expect(screen.queryByRole("tab", { name: /invite/i })).not.toBeInTheDocument());
    expect(screen.queryByRole("region", { name: /invite/i })).not.toBeInTheDocument();
    // The tab bar loses Invite and selects Gifts in separate renders: wait for the second.
    await waitFor(() => expect(screen.getByRole("tab", { name: /gifts/i })).toHaveAttribute("aria-selected", "true"));
  });
});

describe("A heads-up banner on a guest's phone, from whichever tab they're on", () => {
  /** Ann and Bob go first; Dee, on her phone, is third. */
  async function deeIsThird() {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Troop swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
    for (const name of ["Ann", "Bob"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
    const dee = await server.signedIn("dee@example.com");
    await dee.join(id, "Dee");
    const deeId = (await host.game(id))!.players.find((p) => p.name === "Dee")!.id;
    await host.command(id, { type: "StartGame" });
    return { ...server, host, id, dee, deeId, user: userEvent.setup() };
  }
  const banner = () => screen.queryByRole("status", { name: /your turn/i });

  afterEach(() => {
    delete (navigator as { vibrate?: unknown }).vibrate;
  });

  it("says they're up soon, then On Deck, then that it's their turn, on the Chat tab, and goes once they've picked", async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true, writable: true });
    const { host, id, dee, deeId, user } = await deeIsThird();
    openApp(dee, `/games/${id}`);
    await user.click(await tab(/chat/i));
    await screen.findByRole("feed");
    // Third in line: drawn at the start as the heads-up after On Deck, a quiet banner with no buzz.
    await waitFor(() => expect(banner()).toHaveTextContent(/you're up soon, after the next turn/i));
    expect(vibrate).not.toHaveBeenCalled();

    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
    await waitFor(() => expect(banner()).toHaveTextContent(/heads up — you're on deck! get ready to pick next\./i));
    // The buzz comes from an effect just after the banner renders: wait for it rather than racing it.
    await waitFor(() => expect(vibrate).toHaveBeenLastCalledWith(100));

    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
    await waitFor(() => expect(banner()).toHaveTextContent(/it's your turn! look up and pick a gift\./i));
    // The buzz comes from an effect just after the banner renders: wait for it rather than racing it.
    await waitFor(() => expect(vibrate).toHaveBeenLastCalledWith([120, 60, 120]));
    expect(await tab(/chat/i)).toHaveAttribute("aria-selected", "true");

    await host.command(id, { type: "OpenGift", playerId: deeId, giftId: "hat", name: "Hat" });
    await waitFor(() => expect(banner()).not.toBeInTheDocument());
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it("jumps to the Gifts from the banner, and offers no jump on the Gifts", async () => {
    const { host, id, dee, user } = await deeIsThird();
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
    openApp(dee, `/games/${id}`);
    await user.click(await tab(/chat/i));

    await waitFor(() => expect(banner()).toHaveTextContent(/on deck/i));
    await user.click(within(banner()!).getByRole("button", { name: /go to gifts/i }));

    expect(await tab(/gifts/i)).toHaveAttribute("aria-selected", "true");
    expect(banner()).toHaveTextContent(/on deck/i);
    expect(within(banner()!).queryByRole("button")).not.toBeInTheDocument();
  });

  it("doesn't buzz when the page opens already on their turn", async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true, writable: true });
    const { host, id, dee, user } = await deeIsThird();
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
    openApp(dee, `/games/${id}`);
    await user.click(await tab(/chat/i));

    await waitFor(() => expect(banner()).toHaveTextContent(/it's your turn/i));
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("still shows on a phone that can't buzz", async () => {
    const { host, id, dee, user } = await deeIsThird();
    openApp(dee, `/games/${id}`);
    await user.click(await tab(/chat/i));
    await screen.findByRole("feed");
    expect("vibrate" in navigator).toBe(false);

    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });

    await waitFor(() => expect(banner()).toHaveTextContent(/on deck/i));
  });
});
