import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browser, drawInOrder, onTab, openApp, startServer } from "./harness.js";

/** Laptop or phone: the test browser has no screen size of its own. */
function screenWidth(wide: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: wide && query.includes("min-width"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
}
beforeEach(() => screenWidth(false));
afterEach(() => vi.unstubAllGlobals());

/** A Self sign-up Game made for later: Ann and Bob signed up ahead from the link; Cat has no phone, so the Host typed her in. */
async function lunchSwap({ later = true } = {}) {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Holiday lunch", later, options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
  const ann = await server.signedIn("ann@example.com");
  await ann.join(id, "Ann");
  const bob = await server.signedIn("bob@example.com");
  await bob.join(id, "Bob");
  await host.command(id, { type: "AddPlayer", playerId: "cat", name: "Cat" });
  return { ...server, host, ann, bob, id, user: userEvent.setup() };
}

const ask = () => screen.queryByRole("region", { name: /check in/i });

describe("Making a Game for later", () => {
  it("asks when the swap is on New Game, and says the day has two steps: Open check-in, then Start game", async () => {
    const { signedIn } = await startServer();
    const host = await signedIn("host@example.com");
    openApp(host);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /new game/i }));

    const when = screen.getByRole("group", { name: /when is the swap/i });
    expect(within(when).getByRole("radio", { name: /right now/i })).toBeChecked();
    await user.click(within(when).getByRole("radio", { name: /later/i }));
    expect(when).toHaveTextContent(/open check-in.*start game/i);
    await user.click(screen.getByRole("button", { name: /use recommended settings/i }));

    // The new Game's console leads with Open check-in, says when, and repeats the two steps in its tips.
    const open = await screen.findByRole("button", { name: /open check-in/i });
    expect(open.parentElement).toHaveTextContent(/as people arrive, well before you start/i);
    expect(screen.queryByRole("button", { name: /^start game$/i })).not.toBeInTheDocument();
    expect(screen.getByRole("note", { name: /on the day/i })).toHaveTextContent(/open check-in.*start game/i);
    expect((await host.myGames())[0]).toBeDefined();
  });
});

describe("Check-in, on the Host's console", () => {
  it("lists who hasn't checked in, lets the Host check someone in, and asks before starting without the rest", async () => {
    const { host, id, user } = await lunchSwap();
    openApp(host, `/games/${id}`);

    await user.click(await screen.findByRole("button", { name: /open check-in/i }));
    const list = await screen.findByRole("region", { name: /^check-in$/i });
    expect(list).toHaveTextContent(/checked in: 1 of 3/i); // Cat, typed in by the Host, counts as here
    expect(within(list).getByRole("list", { name: /not checked in yet/i })).toHaveTextContent(/ann.*bob/i);

    await user.click(within(list).getByRole("button", { name: /check in ann/i }));
    await waitFor(() => expect(screen.getByRole("region", { name: /^check-in$/i })).toHaveTextContent(/checked in: 2 of 3/i));

    await user.click(screen.getByRole("button", { name: /^start game$/i }));
    const anyway = screen.getByRole("group", { name: /start anyway/i });
    expect(anyway).toHaveTextContent(/1 person hasn't checked in yet/i);
    await user.click(within(anyway).getByRole("button", { name: /start anyway/i }));

    await waitFor(async () => expect((await host.game(id))!.phase).toBe("playing"));
    const game = (await host.game(id))!;
    expect([...game.active, ...game.onDeck].map((p) => game.players.find((x) => x.id === p)!.name).sort()).toEqual(["Ann", "Cat"]);
  });

  it("checks an optional count of the gifts on the table against the Players, before starting", async () => {
    const { host, id, user } = await lunchSwap({ later: false });
    openApp(host, `/games/${id}`);
    const count = await screen.findByRole("spinbutton", { name: /gifts on the table/i });
    expect(screen.getByText(/if you count the gifts/i)).toBeInTheDocument();

    await user.type(count, "2");
    expect(screen.getByText(/they don't match/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^start game$/i }));
    expect(screen.getByRole("group", { name: /start anyway/i })).toHaveTextContent(/you counted 2 gifts for 3 players/i);
    await user.click(screen.getByRole("button", { name: /not yet/i }));

    await user.clear(count);
    await user.type(count, "3");
    expect(screen.getByText(/it matches/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^start game$/i }));
    await waitFor(async () => expect((await host.game(id))!.phase).toBe("playing"));
  });

  it("is the same on a laptop", async () => {
    screenWidth(true);
    const { host, id, user } = await lunchSwap();
    openApp(host, `/games/${id}`);
    await user.click(await screen.findByRole("button", { name: /open check-in/i }));
    expect(await screen.findByRole("region", { name: /^check-in$/i })).toHaveTextContent(/checked in: 1 of 3/i);
    expect(screen.getByRole("button", { name: /^start game$/i })).toBeInTheDocument();
  });
});

describe("Check-in, on a Player's phone", () => {
  it("isn't asked before check-in opens; then asks once, and Yes checks them in", async () => {
    const { host, ann, id, user } = await lunchSwap();
    openApp(ann, `/games/${id}`);
    await screen.findByText(/waiting for the host to start/i);
    expect(ask()).not.toBeInTheDocument();

    await host.openCheckIn(id);
    const question = await screen.findByRole("region", { name: /check in/i });
    expect(question).toHaveTextContent(/did you bring your gift today/i);
    expect(screen.getByText(/checking in · 1 of 3 so far/i)).toBeInTheDocument();
    await user.click(within(question).getByRole("button", { name: /yes, i'm playing/i }));

    await waitFor(() => expect(ask()).not.toBeInTheDocument());
    expect((await host.game(id))!.checkIn.waiting).not.toContain((await ann.game(id))!.me!.playerId);
  });

  it("lets someone who forgot their gift watch instead, as a Guest who can still chat", async () => {
    const { host, bob, id, user } = await lunchSwap();
    await host.openCheckIn(id);
    openApp(bob, `/games/${id}`);

    await user.click(await screen.findByRole("button", { name: /i forgot it, i'll watch/i }));
    expect(await screen.findByText(/no worries: you're watching this one/i)).toBeInTheDocument();
    await waitFor(async () => expect((await host.game(id))!.players.map((p) => p.name)).not.toContain("Bob"));
    expect((await bob.game(id))!.me).toBeNull();

    cleanup();
    openApp(bob, `/games/${id}`);
    await onTab(/^post/i);
    expect(await screen.findByRole("form", { name: /post to the chat/i })).toBeInTheDocument();
  });

  it("asks someone joining once check-in is open to say they brought it", async () => {
    const { host, id, signedIn, user } = await lunchSwap();
    await host.openCheckIn(id);
    openApp(await signedIn("dot@example.com"), `/games/${id}`, { welcome: true });
    await user.click(await screen.findByRole("radio", { name: /playing/i }));
    expect(await screen.findByRole("checkbox", { name: /i brought a wrapped gift, and it's here/i })).toBeInTheDocument();
  });

  it("calls signing up ahead a plan, before check-in opens", async () => {
    const { id, signedIn, user } = await lunchSwap();
    openApp(await signedIn("dot@example.com"), `/games/${id}`, { welcome: true });
    await user.click(await screen.findByRole("radio", { name: /playing/i }));
    expect(await screen.findByRole("checkbox", { name: /i'm bringing a wrapped gift/i })).toBeInTheDocument();
  });
});

describe("The big screen during check-in", () => {
  it("asks everyone to check in on their phone, with how many have", async () => {
    const { host, id } = await lunchSwap();
    await host.openCheckIn(id);
    openApp(host, `/games/${id}/screen`);
    expect(await screen.findByText(/check in on your phone · 1 of 3 checked in so far/i)).toBeInTheDocument();
  });
});

describe("A Game made for right now", () => {
  it("has no check-in: Start game is there from the beginning, as before", async () => {
    const { host, ann, id } = await lunchSwap({ later: false });
    openApp(host, `/games/${id}`);
    expect(await screen.findByRole("button", { name: /^start game$/i })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /open check-in/i })).not.toBeInTheDocument();
    cleanup();
    openApp(ann, `/games/${id}`);
    await screen.findByText(/waiting for the host to start/i);
    expect(ask()).not.toBeInTheDocument();
  });
});

describe("The big screen, in a Game made for right now with a guest list", () => {
  /** Ann signed up on her phone; Bob is on the Host's guest list and hasn't yet said he brought his gift. */
  async function officeSwap() {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Office swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
    const ann = await server.signedIn("ann@example.com");
    await ann.join(id, "Ann");
    await host.addGuest(id, "Bob", "bob@example.com");
    const bob = await server.signedIn("bob@example.com");
    return { ...server, host, bob, id };
  }

  it("asks guests to check in on the QR code while someone on the list hasn't, then goes back to waiting", async () => {
    const { host, bob, id, origin } = await officeSwap();
    const { checkIn } = (await host.game(id))!;
    expect(checkIn.open).toBe(false);
    expect(checkIn.waiting).toHaveLength(1);
    openApp(browser(origin), `/games/${id}/screen`);

    expect(await screen.findByText(/check in on your phone · 1 of 2 checked in so far/i)).toBeInTheDocument();
    expect(screen.queryByText(/waiting for the host to start/i)).not.toBeInTheDocument();

    await bob.checkIn(id, true);
    expect(await screen.findByText(/waiting for the host to start · 2 players so far/i)).toBeInTheDocument();
    expect(screen.queryByText(/check in on your phone/i)).not.toBeInTheDocument();
  });

  it("asks the same on the Gifts view before the start", async () => {
    const { host, bob, id, origin } = await officeSwap();
    await host.setScreen(id, "gifts");
    openApp(browser(origin), `/games/${id}/screen`);

    expect(await screen.findByText("Check in on your phone")).toBeInTheDocument();
    expect(screen.getByText("1 of 2 checked in so far")).toBeInTheDocument();

    await bob.checkIn(id, true);
    expect(await screen.findByText("Waiting for the Host to start")).toBeInTheDocument();
    expect(screen.getByText("2 players so far")).toBeInTheDocument();
  });

  it("just waits when nobody on the list is still to confirm", async () => {
    const { host, id, origin } = await lunchSwap({ later: false });
    expect((await host.game(id))!.checkIn.waiting).toEqual([]);
    openApp(browser(origin), `/games/${id}/screen`);

    expect(await screen.findByText(/waiting for the host to start · 3 players so far/i)).toBeInTheDocument();
  });
});

describe("A party where people sign up at the door", () => {
  it("is suggested on New Game: tick the box and people add themselves as Players from their phones", async () => {
    const { signedIn } = await startServer();
    const host = await signedIn("host@example.com");
    openApp(host);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /new game/i }));

    const box = screen.getByRole("checkbox", { name: /let people sign themselves up on their phones/i });
    expect(box).not.toBeChecked();
    expect(box.closest("div")).toHaveTextContent(/tip: for a party where people arrive and scan the qr code/i);
    await user.click(box);
    await user.click(screen.getByRole("button", { name: /use recommended settings/i }));

    await screen.findByRole("heading", { name: /players \(0\)/i });
    const id = (await host.myGames())[0]!.id;
    expect((await host.game(id))!.rosterMode).toBe("self");
  });

  it("shows the Host how many are playing and who's watching, by name; once it starts, watching folds to a count", async () => {
    const { host, id, signedIn, user } = await lunchSwap({ later: false });
    const dot = await signedIn("dot@example.com");
    await dot.game(id); // opened it, signed in
    await dot.changeMyName(id, "Dot");
    openApp(host, `/games/${id}`);

    expect(await screen.findByRole("heading", { name: "Players (3)" })).toBeInTheDocument();
    const watching = await screen.findByRole("region", { name: /watching \(1\)/i });
    expect(within(watching).getByRole("list", { name: /watching/i })).toHaveTextContent("Dot");

    await user.click(screen.getByRole("button", { name: /^start game$/i }));
    await waitFor(() => expect(screen.queryByRole("region", { name: /watching/i })).not.toBeInTheDocument());
    expect(screen.getByText("Watching (1)")).toBeInTheDocument(); // folded away, a tap to open
  });
});
