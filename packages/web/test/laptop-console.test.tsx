import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UNREACHABLE } from "../src/api.js";
import { drawInOrder, openApp, startServer } from "./harness.js";

/** A laptop: wide enough for the two-column Host console (the test browser has no screen size of its own). */
function screenWidth(wide: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: wide && query.includes("min-width"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
}
beforeEach(() => screenWidth(true));
afterEach(() => vi.unstubAllGlobals());

async function hosting(players: string[] = [], maxSteals = 3) {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Acme Holiday Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals } });
  for (const name of players) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
  return { ...server, host, id, user: userEvent.setup() };
}

const participants = () => screen.findByRole("region", { name: /participants/i });
const tracker = () => screen.findByRole("region", { name: /gift tracker/i });
const row = async (name: string) => within(await participants()).findByRole("listitem", { name: new RegExp(`^${name}\\b`) });
const giftRow = async (name: string) => within(await tracker()).findByRole("listitem", { name });

describe("The Host console on a laptop", () => {
  it("is v1's layout: a banner, a menu bar, Participants beside the Gift Tracker, and End Game at the foot", async () => {
    const { host, id } = await hosting(["Ann", "Bob"]);
    openApp(host, `/games/${id}`);

    expect(await screen.findByRole("banner")).toHaveTextContent("Acme Holiday Party");
    const menu = screen.getByRole("navigation", { name: /console/i });
    expect(within(menu).getByRole("link", { name: /scoreboard/i })).toHaveAttribute("target", "_blank");
    expect(within(menu).getByRole("link", { name: /scoreboard/i })).toHaveAttribute("href", `/games/${id}/screen`);
    expect(within(menu).getByRole("link", { name: /settings/i })).toHaveAttribute("href", `/games/${id}/settings`);
    expect(within(menu).getByRole("button", { name: /invite/i })).toBeInTheDocument();
    expect(await participants()).toBeInTheDocument();
    expect(await tracker()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /end game/i })).toBeInTheDocument();
  });

  it("adds Participants and starts the Game; the Player who's up comes first, with the turn's buttons", async () => {
    const { host, id, user } = await hosting();
    openApp(host, `/games/${id}`);

    const list = await participants();
    for (const name of ["Ann", "Bob", "Cat"]) {
      await user.type(within(list).getByLabelText(/participant's name/i), name);
      await user.click(within(list).getByRole("button", { name: /^add$/i }));
      await within(list).findByText(name);
    }
    await user.click(within(list).getByRole("button", { name: /start game/i }));

    const ann = await row("Ann");
    for (const action of [/open/i, /steal/i, /skip/i]) expect(within(ann).getByRole("button", { name: action })).toBeInTheDocument();
    const names = within(list)
      .getAllByRole("listitem")
      .map((li) => li.getAttribute("aria-label")!.split(" ")[0]);
    expect(names[0]).toBe("Ann");
    expect(within(await row("Bob")).getByText(/on deck/i)).toBeInTheDocument();
  });

  it("opens a Gift from a dialog, and the Gift Tracker shows who holds it and its steals", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob"]);
    await host.command(id, { type: "StartGame" });
    openApp(host, `/games/${id}`);

    await user.click(within(await row("Ann")).getByRole("button", { name: /open/i }));
    const dialog = await screen.findByRole("dialog", { name: /ann/i });
    await user.type(within(dialog).getByLabelText(/what's inside/i), "Bluetooth speaker");
    await user.click(within(dialog).getByRole("button", { name: /save/i }));

    const gift = await giftRow("Bluetooth speaker");
    expect(gift).toHaveTextContent(/held by ann/i);
    expect(gift).toHaveTextContent(/0\/3 steals/i);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the Open gift dialog, with what was typed, when the Save doesn't reach the server, and says so loudly", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob"]);
    await host.command(id, { type: "StartGame" });
    const command = host.command.bind(host);
    let offline = true;
    host.command = (gameId, c, draws) => (offline ? Promise.resolve({ ok: false, code: "Unreachable", message: UNREACHABLE } as const) : command(gameId, c, draws));
    openApp(host, `/games/${id}`);

    await user.click(within(await row("Ann")).getByRole("button", { name: /open/i }));
    const dialog = await screen.findByRole("dialog", { name: /ann/i });
    await user.type(within(dialog).getByLabelText(/what's inside/i), "Bluetooth speaker");
    await user.click(within(dialog).getByRole("button", { name: /save/i }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/not saved.*internet connection/i);
    expect(within(dialog).getByLabelText(/what's inside/i)).toHaveValue("Bluetooth speaker");
    expect(screen.getByRole("alert", { name: /not connected/i })).toHaveTextContent(/last change was not saved/i);

    offline = false;
    await user.click(within(dialog).getByRole("button", { name: /try again/i }));
    expect(await giftRow("Bluetooth speaker")).toHaveTextContent(/held by ann/i);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert", { name: /not connected/i })).not.toBeInTheDocument();
  });

  it("doesn't throw away a typed gift name when a click lands on the backdrop", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob"]);
    await host.command(id, { type: "StartGame" });
    openApp(host, `/games/${id}`);

    await user.click(within(await row("Ann")).getByRole("button", { name: /open/i }));
    const dialog = await screen.findByRole("dialog", { name: /ann/i });
    await user.type(within(dialog).getByLabelText(/what's inside/i), "Mug");
    await user.click(dialog.parentElement!); // the backdrop around it
    expect(screen.getByRole("dialog", { name: /ann/i })).toBeInTheDocument();

    await user.clear(within(dialog).getByLabelText(/what's inside/i));
    await user.click(dialog.parentElement!); // nothing typed: the backdrop closes it, as before
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("steals by picking a Gift in the Gift Tracker, as in v1", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "speaker", name: "Speaker" });
    openApp(host, `/games/${id}`);

    await user.click(within(await row("Bob")).getByRole("button", { name: /steal/i }));
    expect(within(await row("Bob")).getByText(/select a gift/i)).toBeInTheDocument();
    await user.click(within(await giftRow("Speaker")).getByRole("button", { name: /select gift/i }));

    await waitFor(async () => expect(await giftRow("Speaker")).toHaveTextContent(/held by bob/i));
    expect(await giftRow("Speaker")).toHaveTextContent(/1\/3 steals/i);
  });

  it("can cancel a steal, skip a Player, and undo a Pick", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat"]);
    await host.command(id, { type: "StartGame" });
    openApp(host, `/games/${id}`);

    await user.click(within(await row("Ann")).getByRole("button", { name: /steal/i }));
    await user.click(within(await row("Ann")).getByRole("button", { name: /cancel/i }));
    expect(within(await row("Ann")).getByRole("button", { name: /open/i })).toBeInTheDocument();

    await user.click(within(await row("Ann")).getByRole("button", { name: /skip/i }));
    await waitFor(async () => expect(within(await row("Bob")).getByRole("button", { name: /open/i })).toBeInTheDocument());

    // Undo takes back a Pick (an open or a steal), not a Skip.
    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
    await giftRow("Mug");
    await user.click(screen.getByRole("button", { name: /undo/i }));
    await waitFor(async () => expect(within(await row("Bob")).getByRole("button", { name: /open/i })).toBeInTheDocument());
    expect(within(await tracker()).queryByRole("listitem", { name: "Mug" })).not.toBeInTheDocument();
  });
});

describe("Call next and Skip on a laptop", () => {
  it("asks before calling someone next; Cancel leaves the draw alone", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat", "Dot", "Eve"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "mug", name: "Mug" });
    openApp(host, `/games/${id}`);

    await user.click(within(await row("Eve")).getByRole("button", { name: "Call Eve next" }));
    const ask = within(await row("Eve")).getByRole("group", { name: /call eve up next/i });
    expect(ask).toHaveTextContent("Call Eve up next? (closes Undo)");
    await user.click(within(ask).getByRole("button", { name: /cancel/i }));
    expect((await host.game(id))!.onDeck).toEqual(["cat", "dot"]);

    await user.click(within(await row("Eve")).getByRole("button", { name: "Call Eve next" }));
    await user.click(within(await row("Eve")).getByRole("button", { name: /yes, call next/i }));
    await waitFor(async () => expect((await host.game(id))!.onDeck[0]).toBe("eve"));
  });

  it("skips in one click with nothing to undo, and asks first when a Pick could still be undone", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "mug", name: "Mug" });
    openApp(host, `/games/${id}`);

    await user.click(within(await row("Bob")).getByRole("button", { name: "Skip Bob" }));
    const ask = within(await row("Bob")).getByRole("group", { name: /skip bob\?/i });
    expect(ask).toHaveTextContent(/they'll be drawn again later; this closes undo/i);
    await user.click(within(ask).getByRole("button", { name: /cancel/i }));
    expect(screen.getByRole("button", { name: /undo/i })).toBeEnabled();
    expect((await host.game(id))!.active).toEqual(["bob"]);

    await user.click(within(await row("Bob")).getByRole("button", { name: "Skip Bob" }));
    await user.click(within(await row("Bob")).getByRole("button", { name: /^skip$/i }));
    await waitFor(async () => expect(within(await row("Cat")).getByRole("button", { name: /open/i })).toBeInTheDocument());
  });
});

describe("Someone who has gone home, on a laptop", () => {
  it("sets aside a Player who hasn't played, up or on deck, after asking; Back puts them in the draw again", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat", "Dot", "Eve"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "mug", name: "Mug" });
    openApp(host, `/games/${id}`);

    // Ann has played: she stays.
    expect(within(await row("Ann")).queryByRole("button", { name: "Ann has gone home" })).not.toBeInTheDocument();

    // Dot is on deck: Cancel leaves her be; Yes sets her aside, and Eve is drawn in her place.
    await user.click(within(await row("Dot")).getByRole("button", { name: "Dot has gone home" }));
    const ask = within(await row("Dot")).getByRole("group", { name: /dot has gone home\?/i });
    expect(ask).toHaveTextContent("won't be drawn unless you bring them back. (closes Undo)");
    await user.click(within(ask).getByRole("button", { name: /cancel/i }));
    expect((await host.game(id))!.onDeck).toEqual(["cat", "dot"]);
    await user.click(within(await row("Dot")).getByRole("button", { name: "Dot has gone home" }));
    await user.click(within(await row("Dot")).getByRole("button", { name: "Yes, gone home" }));
    await waitFor(async () => expect((await host.game(id))!.onDeck).toEqual(["cat", "eve"]));
    expect((await host.game(id))!.gone).toEqual(["dot"]);
    expect(await row("Dot")).toHaveAccessibleName("Dot — gone home");

    // Bob is up: the same, from his turn's buttons; Cat is up next.
    await user.click(within(await row("Bob")).getByRole("button", { name: "Bob has gone home" }));
    await user.click(within(await row("Bob")).getByRole("button", { name: "Yes, gone home" }));
    await waitFor(async () => expect((await host.game(id))!.active).toEqual(["cat"]));

    // Dot was only outside: Back, and she's in the draw again.
    await user.click(within(await row("Dot")).getByRole("button", { name: "Bring Dot back" }));
    await waitFor(async () => expect((await host.game(id))!.gone).toEqual(["bob"]));
    await waitFor(async () => expect((await host.game(id))!.onDeck).toEqual(["eve", "dot"]));
  });
});

describe("Picking the Gift to steal on a laptop", () => {
  const filter = () => screen.queryByRole("searchbox", { name: /filter gifts or holders/i });
  const shownGifts = async () =>
    within(await tracker())
      .getAllByRole("listitem")
      .map((li) => li.getAttribute("aria-label"));

  it("narrows the Gift Tracker by Gift or holder while picking, and clears the filter when the steal ends", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat", "Dan"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "speaker", name: "Speaker" });
    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
    await host.command(id, { type: "OpenGift", playerId: "cat", giftId: "socks", name: "Socks" });
    openApp(host, `/games/${id}`);

    await giftRow("Speaker");
    await user.click(within(await row("Dan")).getByRole("button", { name: /steal/i }));

    await user.type(filter()!, "MUG");
    expect(await shownGifts()).toEqual(["Mug"]);
    await user.clear(filter()!);
    await user.type(filter()!, "ann");
    expect(await shownGifts()).toEqual(["Speaker"]);

    await user.click(within(await row("Dan")).getByRole("button", { name: /cancel/i }));
    expect(filter()).toHaveValue("");
    expect(await shownGifts()).toEqual(["Speaker", "Mug", "Socks"]);

    await user.click(within(await row("Dan")).getByRole("button", { name: /steal/i }));
    expect(filter()).toHaveValue("");
    expect(await shownGifts()).toEqual(["Speaker", "Mug", "Socks"]);
  });

  it("hides Frozen Gifts while picking, and says how many it's showing", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat", "Dan"], 1);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "speaker", name: "Speaker" });
    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
    await host.command(id, { type: "Steal", playerId: "cat", giftId: "speaker" }); // Frozen with Cat; Ann is up
    openApp(host, `/games/${id}`);

    expect(await giftRow("Speaker")).toHaveTextContent(/frozen/i);
    await user.click(within(await row("Ann")).getByRole("button", { name: /steal/i }));

    expect(await shownGifts()).toEqual(["Mug"]);
    expect(within(await tracker()).getByText(/^showing 1 stealable gift$/i)).toBeInTheDocument();

    await user.click(within(await row("Ann")).getByRole("button", { name: /cancel/i }));
    expect(await shownGifts()).toEqual(["Speaker", "Mug"]);
    expect(await tracker()).not.toHaveTextContent(/showing/i);
  });

  it("shows the Gift just taken from a Victim as No take-backs, with nothing to click", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat", "Dan"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "speaker", name: "Speaker" });
    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
    await host.command(id, { type: "Steal", playerId: "cat", giftId: "speaker" }); // Ann is up, and can't take it back
    openApp(host, `/games/${id}`);

    await user.click(within(await row("Ann")).getByRole("button", { name: /steal/i }));

    const speaker = await giftRow("Speaker");
    expect(speaker).toHaveTextContent(/no take-backs/i);
    expect(within(speaker).queryByRole("button", { name: /select gift/i })).not.toBeInTheDocument();
    expect(within(await giftRow("Mug")).getByRole("button", { name: /select gift/i })).toBeInTheDocument();
  });

  it("says no Gift can be stolen, rather than No gifts match, when there's nothing to pick and no filter", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat"], 1);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "speaker", name: "Speaker" });
    await host.command(id, { type: "Steal", playerId: "bob", giftId: "speaker" }); // Frozen with Bob; Ann is up
    openApp(host, `/games/${id}`);

    await giftRow("Speaker");
    await user.click(within(await row("Ann")).getByRole("button", { name: /steal/i }));

    expect(within(await tracker()).getByText("No gifts can be stolen right now.")).toBeInTheDocument();
    expect(within(await tracker()).queryByText(/no gifts match/i)).not.toBeInTheDocument();
  });

  it("says No gifts match when the filter leaves nothing", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "speaker", name: "Speaker" });
    openApp(host, `/games/${id}`);

    await giftRow("Speaker");
    await user.click(within(await row("Bob")).getByRole("button", { name: /steal/i }));
    await user.type(filter()!, "zebra");

    expect(within(await tracker()).getByText("No gifts match.")).toBeInTheDocument();
    expect(within(await tracker()).queryByText(/can be stolen/i)).not.toBeInTheDocument();
  });

  it("puts the cursor in the filter, and Escape cancels the steal", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "speaker", name: "Speaker" });
    openApp(host, `/games/${id}`);

    await giftRow("Speaker");
    await user.click(within(await row("Bob")).getByRole("button", { name: /steal/i }));
    expect(filter()).toHaveFocus();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText(/pick the gift bob takes/i)).not.toBeInTheDocument());
    expect(within(await row("Bob")).getByRole("button", { name: /steal/i })).toBeInTheDocument();
  });

  it("leaves the Gift Tracker as it was when nobody is stealing", async () => {
    const { host, id } = await hosting(["Ann", "Bob", "Cat", "Dan"], 1);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "speaker", name: "Speaker" });
    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
    await host.command(id, { type: "Steal", playerId: "cat", giftId: "speaker" });
    openApp(host, `/games/${id}`);

    expect(await giftRow("Speaker")).not.toHaveTextContent(/no take-backs/i);
    expect(await shownGifts()).toEqual(["Speaker", "Mug"]);
  });

  it("keeps the filter in view when nobody is stealing, to find a Gift or who has it in a big swap", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat", "Dan"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "speaker", name: "Speaker" });
    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
    openApp(host, `/games/${id}`);

    await giftRow("Speaker");
    await user.type(filter()!, "bob");
    expect(await shownGifts()).toEqual(["Mug"]);
    // Starting a steal starts from every Gift, with the cursor in the box.
    await user.click(within(await row("Cat")).getByRole("button", { name: /steal/i }));
    expect(filter()).toHaveValue("");
    expect(filter()).toHaveFocus();
  });
});

describe("Swap holders on a laptop", () => {
  it("gives a Gift recorded to the wrong Player to the one who has it, and theirs to the other", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat", "Dan"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "speaker", name: "Speaker" });
    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
    openApp(host, `/games/${id}`);

    await user.click(within(await giftRow("Speaker")).getByRole("button", { name: /swap holders: speaker/i }));
    const dialog = await screen.findByRole("dialog", { name: /swap holders: speaker/i });
    expect(dialog).toHaveTextContent(/speaker is recorded with ann/i);
    await user.click(within(dialog).getByRole("button", { name: /bob has mug/i }));
    expect(dialog).toHaveTextContent(/bob gets speaker, and ann gets mug/i);
    await user.click(within(dialog).getByRole("button", { name: /swap them/i }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const game = (await host.game(id))!;
    expect(game.gifts.map((g) => [g.id, g.holderId])).toEqual([
      ["speaker", "bob"],
      ["mug", "ann"],
    ]);
  });
});

describe("Undo on a laptop", () => {
  it("is off until there's a Pick to take back, then says which, and is off again once it's undone", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob", "Cat"]);
    await host.command(id, { type: "StartGame" });
    openApp(host, `/games/${id}`);
    const undo = () => screen.getByRole("button", { name: /undo last pick/i });

    await participants();
    expect(undo()).toBeDisabled();

    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "mug", name: "Mug" });
    await waitFor(() => expect(undo()).toBeEnabled());
    expect(undo()).toHaveAccessibleDescription(/ann opened mug/i);

    await host.command(id, { type: "Steal", playerId: "bob", giftId: "mug" });
    await waitFor(() => expect(undo()).toHaveAccessibleDescription(/bob stole mug from ann/i));

    // It names the Gift as it's called now.
    await host.command(id, { type: "DescribeGift", giftId: "mug", name: "Yeti tumbler", description: "" });
    await waitFor(() => expect(undo()).toHaveAccessibleDescription(/bob stole yeti tumbler from ann/i));

    await user.click(undo());
    await waitFor(() => expect(undo()).toBeDisabled());
    expect(undo()).not.toHaveAccessibleDescription(/stole/i);
  });
});

describe("The end of the Game on a laptop", () => {
  /** Ann and Bob have each opened a Gift (Socks, Mug), so every Turn is done. */
  async function everyTurnDone() {
    const game = await hosting(["Ann", "Bob"]);
    const { host, id } = game;
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
    await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
    return game;
  }
  const menu = () => screen.findByRole("navigation", { name: /console/i });

  it("keeps End Game out of the menu bar while Turns are still going", async () => {
    const { host, id } = await hosting(["Ann", "Bob"]);
    await host.command(id, { type: "StartGame" });
    openApp(host, `/games/${id}`);
    await row("Ann");

    expect(within(await menu()).queryByRole("button", { name: /end game/i })).not.toBeInTheDocument();
  });

  it("puts End Game in the menu bar too once every Turn is done, and through the Final Round", async () => {
    const { host, id, user } = await everyTurnDone();
    openApp(host, `/games/${id}`);

    expect(await within(await menu()).findByRole("button", { name: /end game/i })).toBeInTheDocument();
    expect(within(screen.getByRole("contentinfo")).getByRole("button", { name: /end game/i })).toBeInTheDocument();

    await host.command(id, { type: "StartFinalRound", finalists: 1, leftoverGifts: 0 });
    await screen.findByText(/final round · \d+ unopened/i);
    await user.click(within(await menu()).getByRole("button", { name: /end game/i }));
    await user.click(within(await menu()).getByRole("button", { name: /yes, end it now/i }));

    expect(await screen.findByRole("heading", { name: /game over/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /end game/i })).not.toBeInTheDocument();
  });

  it("shows Participants and Gifts as two tabs of one panel once it's over, beside the vote", async () => {
    const { host, id, user } = await everyTurnDone();
    await host.command(id, { type: "EndGame" });
    openApp(host, `/games/${id}`);
    await screen.findByRole("heading", { name: /game over/i });

    const tabs = screen.getByRole("tablist", { name: /who has what/i });
    expect(within(tabs).getByRole("tab", { name: /participants/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/ann.*socks.*bob.*mug/i);
    expect(screen.queryByRole("region", { name: /gift tracker/i })).not.toBeInTheDocument();

    await user.click(within(tabs).getByRole("tab", { name: /gifts/i }));
    const gifts = screen.getByRole("tabpanel");
    expect(within(gifts).getByRole("listitem", { name: "Mug" })).toHaveTextContent(/held by bob/i);
    expect(within(gifts).getByRole("button", { name: /edit mug/i })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /worst gift vote/i })).toBeInTheDocument();
  });
});

describe("Posting to the Chat from a laptop", () => {
  const chat = () => screen.findByRole("region", { name: "Posts" });

  it("opens a composer from the Chat's heading, posts, shows the Post at once and folds away again", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob"]);
    await host.command(id, { type: "StartGame" });
    openApp(host, `/games/${id}`);

    const card = await chat();
    expect(within(card).getByRole("feed", { name: "Chat" })).toBeInTheDocument();
    expect(within(card).queryByRole("form", { name: /post to the chat/i })).not.toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: /post to chat/i }));
    const form = await within(card).findByRole("form", { name: /post to the chat/i });
    const name = within(form).queryByLabelText(/your name/i);
    if (name) await user.type(name, "Jim");
    await user.type(within(form).getByLabelText(/what's happening/i), "Welcome to the swap, everyone!");
    await user.click(within(form).getByRole("button", { name: /^post$/i }));

    expect(await within(within(card).getByRole("feed", { name: "Chat" })).findByText("Welcome to the swap, everyone!")).toBeInTheDocument();
    await waitFor(() => expect(within(card).queryByRole("form", { name: /post to the chat/i })).not.toBeInTheDocument());
  });

  it("can be folded away again without posting", async () => {
    const { host, id, user } = await hosting(["Ann", "Bob"]);
    openApp(host, `/games/${id}`);
    const card = await chat();

    await user.click(within(card).getByRole("button", { name: /post to chat/i }));
    expect(within(card).getByRole("button", { name: /post to chat/i })).toHaveAttribute("aria-expanded", "true");
    await user.click(within(card).getByRole("button", { name: /post to chat/i }));

    expect(within(card).queryByRole("form", { name: /post to the chat/i })).not.toBeInTheDocument();
  });

  it("isn't offered once the Game is over", async () => {
    const { host, id } = await hosting(["Ann", "Bob"]);
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "EndGame" });
    openApp(host, `/games/${id}`);
    await screen.findByRole("heading", { name: /game over/i });

    expect(within(await chat()).queryByRole("button", { name: /post to chat/i })).not.toBeInTheDocument();
  });
});

describe("The Host console on a phone", () => {
  it("stays the single column it is", async () => {
    screenWidth(false);
    const { host, id } = await hosting(["Ann", "Bob"]);
    openApp(host, `/games/${id}`);

    expect(await screen.findByText(/host console/i)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /participants/i })).not.toBeInTheDocument();
  });
});

describe("Finding a Participant on a laptop", () => {
  it("narrows a long list by name, keeping whoever's up in view", async () => {
    const names = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal", "Ivy", "Jo", "Kim"];
    const { host, id, user } = await hosting(names);
    await host.command(id, { type: "StartGame" });
    openApp(host, `/games/${id}`);

    const find = await screen.findByRole("searchbox", { name: /find a participant/i });
    await user.type(find, "kim");
    const shown = within(await participants())
      .getAllByRole("listitem")
      .map((li) => li.getAttribute("aria-label")!.split(" — ")[0]);
    expect(shown).toEqual(["Ann", "Kim"]); // Ann is up
  });
});
