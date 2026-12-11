import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browser, drawInOrder, openApp, startServer } from "./harness.js";

const jpeg = Uint8Array.from(
  atob(
    "/9j/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAeACgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAQG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AsAM2vAAAAAAAAAAf/9k=",
  ),
  (c) => c.charCodeAt(0),
);

/**
 * A party that's over: Ann opened the Fish, Bob stole it twice over; Gus posted a Photo of it, a line everyone
 * laughed at and a dull one; Bob posted one the Host hid; Ann pitched the Fish with a tagline.
 */
async function partyOver() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Office swap", options: { ...RECOMMENDED_OPTIONS, rosterMode: "self", maxSteals: 3 } });
  const ann = await server.signedIn("ann@example.com");
  const bob = await server.signedIn("bob@example.com");
  for (const [who, name] of [[ann, "Ann"], [bob, "Bob"]] as const) {
    const joined = await who.join(id, name);
    if (!joined.ok) throw new Error(joined.message);
  }
  const players = (await host.game(id))!.players;
  const [annId, bobId] = [players.find((p) => p.name === "Ann")!.id, players.find((p) => p.name === "Bob")!.id];
  await host.command(id, { type: "StartGame" });
  await host.command(id, { type: "OpenGift", playerId: annId, giftId: "fish", name: "Singing fish" });
  await ann.setPitch(id, "fish", { tagline: "IT SINGS", text: "Batteries included." });
  await host.command(id, { type: "Steal", playerId: bobId, giftId: "fish" });

  const gus = await server.signedIn("gus@example.com");
  await gus.post(id, { text: "Bob's face", name: "Gus", photo: new File([jpeg], "face.jpg", { type: "image/jpeg" }) });
  await gus.post(id, { text: "Nobody wants the fish. Everybody wants the fish.", name: "Gus" });
  await gus.post(id, { text: "ok", name: "Gus" });
  await bob.post(id, { text: "Something the Host hid" }); // Gus has had his 3 Posts this minute
  const posts = await host.posts(id);
  const byText = (text: string) => posts.find((p) => p.text === text)!.id;
  await ann.react(id, byText("Nobody wants the fish. Everybody wants the fish."), "😂", true);
  await bob.react(id, byText("Nobody wants the fish. Everybody wants the fish."), "😂", true);
  await host.setPostStatus(id, byText("Something the Host hid"), "hidden");
  await host.command(id, { type: "EndGame" });
  return { ...server, host, id };
}

const allHighlights = async () =>
  within(await screen.findByRole("list", { name: /all highlights/i }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);

describe("The night's highlights, on the big screen", () => {
  it("are what everyone saw: the Photos, the funniest Posts first, Pitch taglines and the most-stolen Gift", async () => {
    const { host, id, origin } = await partyOver();
    await host.setScreen(id, "highlights");
    openApp(browser(origin), `/games/${id}/screen`);

    await waitFor(async () => expect(await allHighlights()).toContain("Photo from Gus: Bob's face"));
    const items = await allHighlights();
    const quotes = items.filter((t) => t?.startsWith("Gus: “"));
    expect(quotes[0]).toBe("Gus: “Nobody wants the fish. Everybody wants the fish.”"); // the most laughed at first
    expect(items).toContain("Ann's pitch for Singing fish: IT SINGS");
    expect(items).toContain("Singing fish: Stolen 1 time, the most of the night. Opened by Ann → Stolen by Bob");
    expect(items.join(" ")).not.toMatch(/something the host hid/i);
  });

  it("show tiles filling the screen, starting at once", async () => {
    const { host, id, origin } = await partyOver();
    await host.setScreen(id, "highlights");
    const { container } = openApp(browser(origin), `/games/${id}/screen`);

    await waitFor(() => expect(container.querySelectorAll(".hl-tile").length).toBeGreaterThan(0));
  });

  it("are offered on the Host's switch only once the Game is over", async () => {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Office swap", options: { ...RECOMMENDED_OPTIONS } });
    openApp(host, `/games/${id}`);
    const modes = await screen.findByRole("group", { name: /scoreboard shows/i });
    expect(within(modes).queryByRole("button", { name: /highlights/i })).not.toBeInTheDocument();

    cleanup();
    const over = await partyOver();
    openApp(over.host, `/games/${over.id}`);
    const after = await screen.findByRole("group", { name: /scoreboard shows/i });
    expect(within(after).getByRole("button", { name: /highlights/i })).toBeInTheDocument();
  });

  it("say so when nobody posted", async () => {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Quiet one", options: { ...RECOMMENDED_OPTIONS } });
    await host.command(id, { type: "EndGame" });
    await host.setScreen(id, "highlights");
    openApp(browser(server.origin), `/games/${id}/screen`);
    expect(await screen.findByText(/nobody posted this time/i)).toBeInTheDocument();
  });
});

describe("The night's highlights page, for everyone after the party", () => {
  afterEach(() => Object.assign(navigator, { share: undefined }));

  it("lays out the Photos, the funniest Posts, the pitches and the facts, for anyone with the link", async () => {
    const { id, origin } = await partyOver();
    openApp(browser(origin), `/games/${id}/highlights`);

    expect(await screen.findByText(/the night's highlights/i)).toBeInTheDocument();
    const photos = await screen.findByRole("region", { name: /photos/i });
    expect(await within(photos).findByRole("img", { name: /bob's face/i })).toBeInTheDocument();
    const quotes = within(screen.getByRole("region", { name: /funniest posts/i })).getAllByRole("listitem");
    expect(quotes[0]).toHaveTextContent("Nobody wants the fish. Everybody wants the fish."); // the most laughed at first
    expect(screen.getByRole("region", { name: /the pitches/i })).toHaveTextContent(/IT SINGS.*Ann's pitch for Singing fish/);
    expect(screen.getByRole("region", { name: /the night in numbers/i })).toHaveTextContent(/stolen 1 time/i);
    expect(screen.getByRole("region", { name: /the night in numbers/i })).toHaveTextContent("Opened by Ann → Stolen by Bob");
    expect(screen.getByRole("main")).not.toHaveTextContent(/something the host hid/i);
  });

  it("are linked from a guest's phone and the Host's console once the Game is over", async () => {
    const { host, id, origin } = await partyOver();
    openApp(browser(origin), `/games/${id}`);
    expect(await screen.findByRole("link", { name: /the night's highlights/i })).toHaveAttribute("href", `/games/${id}/highlights`);

    cleanup();
    openApp(host, `/games/${id}`);
    expect(await screen.findByRole("link", { name: /the night's highlights/i })).toHaveAttribute("href", `/games/${id}/highlights`);
  });

  it("wait until the Game is over", async () => {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Still going", options: { ...RECOMMENDED_OPTIONS } });
    openApp(browser(server.origin), `/games/${id}/highlights`);

    expect(await screen.findByText(/once the game is over/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /play the slideshow/i })).not.toBeInTheDocument();
  });

  it("play as a slideshow over the whole screen, and close again", async () => {
    const { id, origin } = await partyOver();
    const user = userEvent.setup();
    const { container } = openApp(browser(origin), `/games/${id}/highlights`);

    await user.click(await screen.findByRole("button", { name: /play the slideshow/i }));
    const show = screen.getByRole("dialog", { name: /slideshow/i });
    await waitFor(() => expect(show.querySelectorAll(".hl-tile").length).toBeGreaterThan(0));

    await user.click(within(show).getByRole("button", { name: /close the slideshow/i }));
    expect(screen.queryByRole("dialog", { name: /slideshow/i })).not.toBeInTheDocument();
    expect(container.querySelectorAll(".hl-tile")).toHaveLength(0);
  });

  it("share this page's link from the phone's share menu", async () => {
    const { id, origin } = await partyOver();
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { share });
    const user = userEvent.setup();
    openApp(browser(origin), `/games/${id}/highlights`);

    await user.click(await screen.findByRole("button", { name: /share the highlights/i }));

    expect(share).toHaveBeenCalledOnce();
    const sent = share.mock.calls[0]![0] as ShareData;
    expect(sent.url).toBe(`${window.location.origin}/games/${id}/highlights`);
    expect(sent.text).toMatch(/office swap/i);
  });
});

describe("A Leg Lamp Reaction in the highlights", () => {
  /** The party, with the Host's Leg Lamp on the line everyone laughed at. */
  async function legLampParty() {
    const party = await partyOver();
    const funny = (await party.host.posts(party.id)).find((p) => p.text === "Nobody wants the fish. Everybody wants the fish.")!;
    await party.host.react(party.id, funny.id, "leg-lamp", true);
    return party;
  }

  it("shows the Leg Lamp icon on the big screen's slideshow, never the words leg-lamp", async () => {
    const { host, id, origin } = await legLampParty();
    await host.setScreen(id, "highlights");
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { container } = openApp(browser(origin), `/games/${id}/screen`);
      await screen.findByRole("list", { name: /all highlights/i });
      const quoteTile = () =>
        [...container.querySelectorAll(".hl-quote")].find((q) => q.textContent?.includes("Nobody wants the fish"))?.closest(".hl-tile") ?? null;
      // Tiles come one at a time: let the slideshow run until the line is up.
      for (let i = 0; i < 30 && !quoteTile(); i++) await vi.advanceTimersByTimeAsync(2400);
      const tile = quoteTile();
      expect(tile).not.toBeNull();
      expect(tile!.querySelector(".hl-reactions svg.glyph")).not.toBeNull();
      expect(tile).toHaveTextContent("😂");
      expect(container).not.toHaveTextContent(/leg-lamp/i);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the Leg Lamp icon on the highlights page, never the words leg-lamp", async () => {
    const { id, origin } = await legLampParty();
    openApp(browser(origin), `/games/${id}/highlights`);

    const quotes = within(await screen.findByRole("region", { name: /funniest posts/i })).getAllByRole("listitem");
    expect(quotes[0]).toHaveTextContent("Nobody wants the fish. Everybody wants the fish.");
    expect(quotes[0]!.querySelector("svg.glyph")).not.toBeNull();
    expect(quotes[0]).toHaveTextContent("😂");
    expect(screen.getByRole("main")).not.toHaveTextContent(/leg-lamp/i);
  });
});

describe("Photos at a busy party", () => {
  it("load as small copies in the Feed and the highlights page, and full size in the big screen's slideshow", async () => {
    const { host, id, origin } = await partyOver();
    openApp(browser(origin), `/games/${id}/highlights`);
    const thumb = await within(await screen.findByRole("region", { name: /photos/i })).findByRole("img", { name: /bob's face/i });
    expect(thumb.getAttribute("src")).toMatch(/\/photo-small\.jpg$/);

    cleanup();
    await host.setScreen(id, "highlights");
    const tv = openApp(browser(origin), `/games/${id}/screen`);
    await waitFor(() => expect(tv.container.querySelector(".hl-photo img")).not.toBeNull());
    // The first screen's big tile goes to the Photo.
    expect(tv.container.querySelector(".hl-photo img")!.getAttribute("src")).toMatch(/\/photo\.jpg$/);
  });
});

describe("The night's superlatives", () => {
  /**
   * Ann and Bob joined on their phones; Cat and Dot were added by the Host. On Cat's turn, Cat steals the Fish from Ann
   * and Ann the Mug from Bob, who opens a Hat; on Dot's turn, Dot steals the Mug from Ann and Ann the Fish from Cat,
   * who opens a Lamp. Gus posts 2 Photos; Ann's pitch for the Fish gets 2 Reactions.
   */
  async function bigNight() {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Office swap", options: { ...RECOMMENDED_OPTIONS, rosterMode: "self", maxSteals: 3 } });
    const ann = await server.signedIn("ann@example.com");
    const bob = await server.signedIn("bob@example.com");
    for (const [who, name] of [[ann, "Ann"], [bob, "Bob"]] as const) {
      const joined = await who.join(id, name);
      if (!joined.ok) throw new Error(joined.message);
    }
    for (const name of ["Cat", "Dot"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
    const players = (await host.game(id))!.players;
    const idOf = (name: string) => players.find((p) => p.name === name)!.id;
    const [a, b] = [idOf("Ann"), idOf("Bob")];
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: a, giftId: "fish", name: "Singing fish" });
    await ann.setPitch(id, "fish", { tagline: "IT SINGS", text: "Batteries included." });
    await host.command(id, { type: "OpenGift", playerId: b, giftId: "mug", name: "Mug" });
    await host.command(id, { type: "Steal", playerId: "cat", giftId: "fish" });
    await host.command(id, { type: "Steal", playerId: a, giftId: "mug" });
    await host.command(id, { type: "OpenGift", playerId: b, giftId: "hat", name: "Hat" });
    await host.command(id, { type: "Steal", playerId: "dot", giftId: "mug" });
    await host.command(id, { type: "Steal", playerId: a, giftId: "fish" });
    await host.command(id, { type: "OpenGift", playerId: "cat", giftId: "lamp", name: "Lamp" });

    const gus = await server.signedIn("gus@example.com");
    for (const text of ["Ann again", "The fish"]) await gus.post(id, { text, name: "Gus", photo: new File([jpeg], "p.jpg", { type: "image/jpeg" }) });
    const pitch = (await host.posts(id)).find((p) => p.pitchFor)!.id;
    await bob.react(id, pitch, "😂", true);
    await gus.react(id, pitch, "😂", true);
    await host.command(id, { type: "EndGame" });
    return { ...server, host, id };
  }
  const numbers = () => screen.findByRole("region", { name: /the night in numbers/i });

  it("show who was stolen from most, the longest Steal chain, the party photographer and the crowd favorite pitch", async () => {
    const { id, origin } = await bigNight();
    openApp(browser(origin), `/games/${id}/highlights`);

    const facts = await numbers();
    await waitFor(() => expect(facts).toHaveTextContent(/🎯 Most Wanted\s*Ann\s*Stolen from 2 times/));
    expect(facts).toHaveTextContent(/🔥 Longest Steal Chain\s*2 steals in one turn\s*Singing fish and Mug/);
    // These two come from the Chat's Posts, which can arrive just after the Game itself.
    await waitFor(() => expect(facts).toHaveTextContent(/📸 Party Photographer\s*Gus\s*Posted 2 photos/));
    await waitFor(() => expect(facts).toHaveTextContent(/🎤 Crowd Favorite Pitch\s*Ann's pitch for Singing fish\s*2 reactions/));
    // The facts there already are stay.
    expect(facts).toHaveTextContent(/stolen 2 times, the most of the night/i);
  });

  it("are in the big screen's slideshow too", async () => {
    const { host, id, origin } = await bigNight();
    await host.setScreen(id, "highlights");
    openApp(browser(origin), `/games/${id}/screen`);

    await waitFor(async () => expect(await allHighlights()).toContain("🎯 Most Wanted: Ann: Stolen from 2 times"));
    // The Party Photographer comes from the Chat's Posts, which can arrive just after the Game itself.
    await waitFor(async () => expect(await allHighlights()).toContain("📸 Party Photographer: Gus: Posted 2 photos"));
  });

  it("are left out of a quiet night that hasn't earned them", async () => {
    const { id, origin } = await partyOver();
    openApp(browser(origin), `/games/${id}/highlights`);

    const facts = await numbers();
    await waitFor(() => expect(facts).toHaveTextContent(/stolen 1 time/i));
    expect(facts).not.toHaveTextContent(/most wanted|longest steal chain|party photographer|crowd favorite/i);
  });
});

describe("The memory book on the highlights page", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lists who went home with what: every Gift, its holder, its Steals and its journey", async () => {
    const { id, origin } = await partyOver();
    openApp(browser(origin), `/games/${id}/highlights`);

    const results = await screen.findByRole("region", { name: /who went home with what/i });
    expect(within(results).getByRole("heading", { name: /🎁 who went home with what/i })).toBeInTheDocument();
    const fish = within(results).getByRole("row", { name: /singing fish/i });
    expect(fish).toHaveTextContent(/singing fish/i);
    expect(fish).toHaveTextContent("Bob");
    expect(fish).toHaveTextContent(/1 steal\b/);
    expect(fish).toHaveTextContent("Opened by Ann → Stolen by Bob");
  });

  it("prints, or saves as a PDF, from a button beside the slideshow and share", async () => {
    const { id, origin } = await partyOver();
    const print = vi.fn();
    vi.spyOn(window, "print").mockImplementation(print);
    const user = userEvent.setup();
    openApp(browser(origin), `/games/${id}/highlights`);

    await user.click(await screen.findByRole("button", { name: /🖨️ print \/ save pdf/i }));

    expect(print).toHaveBeenCalledOnce();
  });
});
