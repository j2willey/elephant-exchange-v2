import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { browser, drawInOrder, openApp, startServer } from "./harness.js";

async function hosting() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Gift exchange", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });
  return { ...server, host, id, user: userEvent.setup() };
}

describe("The Host's console", () => {
  it("says what it is, and offers the scoreboard (in a new tab, for the TV), the guests' link and Settings", async () => {
    const { host, id } = await hosting();
    openApp(host, `/games/${id}`);

    expect(await screen.findByText(/host console/i)).toBeInTheDocument();
    const scoreboard = screen.getByRole("link", { name: /open the scoreboard/i });
    expect(scoreboard).toHaveAttribute("href", `/games/${id}/screen`);
    expect(scoreboard).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: /link for guests/i })).toHaveAttribute("href", `/games/${id}`);
    expect(screen.getByRole("link", { name: /settings/i })).toHaveAttribute("href", `/games/${id}/settings`);
  });

  it("shows the Game's QR code over the console on a phone, for someone in the room to scan", async () => {
    const { host, id, user } = await hosting();
    openApp(host, `/games/${id}`);

    await user.click(await screen.findByRole("button", { name: /show qr code/i }));
    const dialog = await screen.findByRole("dialog", { name: /invite/i });
    expect(await within(dialog).findByRole("img", { name: /qr code to join this game/i })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Gift exchange" })).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /done/i }));
    expect(screen.queryByRole("dialog", { name: /invite/i })).not.toBeInTheDocument();
  });
});

describe("A Game's options, on its Settings", () => {
  const options = () => screen.findByRole("region", { name: /game options/i });

  it("start as the Game was created", async () => {
    const { host, id } = await hosting();
    openApp(host, `/games/${id}/settings`);
    const card = await options();

    expect(within(card).getByLabelText(/name of the game/i)).toHaveValue("Gift exchange");
    expect(within(card).getByLabelText(/players taking a turn at once/i)).toHaveValue(1);
    expect(within(card).getByLabelText(/steals before a gift is frozen/i)).toHaveValue(3);
    expect(within(card).getByLabelText(/seconds per turn/i)).toHaveValue(60);
    expect(within(card).getByRole("radio", { name: /i'll enter them/i })).toBeChecked();
  });

  it("can all be changed, and the console shows them", async () => {
    const { host, id, user } = await hosting();
    openApp(host, `/games/${id}/settings`);
    const card = await options();

    const name = within(card).getByLabelText(/name of the game/i);
    await user.clear(name);
    await user.type(name, "OA Holiday Party");
    fireEvent.change(within(card).getByLabelText(/players taking a turn at once/i), { target: { value: "2" } });
    fireEvent.change(within(card).getByLabelText(/steals before a gift is frozen/i), { target: { value: "2" } });
    fireEvent.change(within(card).getByLabelText(/seconds per turn/i), { target: { value: "90" } });
    await user.click(within(card).getByRole("radio", { name: /players sign up on their phones/i }));
    await user.click(within(card).getByRole("button", { name: /save options/i }));
    expect(await within(card).findByText(/saved/i)).toBeInTheDocument();

    await waitFor(async () =>
      expect(await host.game(id)).toMatchObject({ name: "OA Holiday Party", rosterMode: "self", settings: { activeSlots: 2, maxSteals: 2 }, clock: { turnSeconds: 90 } }),
    );
    await user.click(screen.getByRole("link", { name: /back to the game/i }));
    expect(await screen.findByRole("heading", { name: "OA Holiday Party" })).toBeInTheDocument();
    expect(screen.getByText(/2 players take a turn at once/i)).toHaveTextContent(/frozen after 2 steals/i);
  });

  it("has a tagline the Host can add, shown under the name on the big screen", async () => {
    const { host, id, user, origin } = await hosting();
    openApp(host, `/games/${id}/settings`);
    const card = await options();

    await user.type(within(card).getByLabelText(/tagline/i), "It's going to be a gas!");
    await user.click(within(card).getByRole("button", { name: /save options/i }));
    expect(await within(card).findByText(/saved/i)).toBeInTheDocument();

    openApp(browser(origin), `/games/${id}/screen`);
    const banner = (await screen.findAllByRole("banner")).at(-1)!;
    await waitFor(() => expect(banner).toHaveTextContent(/gift exchange.*it's going to be a gas!/i));
  });

  it("has When & where, which guests see on the welcome screen before the Game starts", async () => {
    const { host, id, user, origin } = await hosting();
    openApp(host, `/games/${id}/settings`);
    const card = await options();

    await user.type(within(card).getByLabelText(/when & where/i), "Fri Dec 12, 10 am · Room B");
    await user.click(within(card).getByRole("button", { name: /save options/i }));
    expect(await within(card).findByText(/saved/i)).toBeInTheDocument();
    cleanup();

    openApp(browser(origin), `/games/${id}`, { welcome: true });
    expect(await screen.findByText(/fri dec 12, 10 am · room b/i)).toBeInTheDocument();
  });
});

describe("The home screen", () => {
  it("doesn't let creating an Organization pass for creating a Game", async () => {
    const { host } = await hosting();
    openApp(host);

    const orgs = await screen.findByRole("region", { name: /your organizations/i });
    expect(within(orgs).getByText(/optional/i)).toBeInTheDocument();
    expect(within(orgs).getByRole("button", { name: /^create organization$/i })).toBeInTheDocument();
  });
});

describe("A demo Game's Host console", () => {
  it("links to its demo view; any other Game's doesn't", async () => {
    const { signedIn } = await startServer();
    const host = await signedIn("host@example.com");
    const demo = await host.createGame({ name: "Demo game", demo: true, options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self", turnSeconds: 60 } });
    const party = await host.createGame({ name: "Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });

    const first = openApp(host, `/games/${demo}`);
    expect(await screen.findByRole("link", { name: /demo view/i })).toHaveAttribute("href", `/games/${demo}/demo`);
    first.unmount();

    openApp(host, `/games/${party}`);
    await screen.findByText(/host console/i);
    expect(screen.queryByRole("link", { name: /demo view/i })).not.toBeInTheDocument();
  });

});

describe("Picking the Gift to steal on the Host's phone", () => {
  /** A started Game with these Players (drawn in the order added), each of the first ones having opened the Gift given. */
  async function playing(players: string[], opened: string[]) {
    const game = await hosting();
    const { host, id } = game;
    for (const name of players) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
    await host.command(id, { type: "StartGame" });
    for (const [i, gift] of opened.entries()) {
      await host.command(id, { type: "OpenGift", playerId: players[i]!.toLowerCase(), giftId: gift.toLowerCase(), name: gift });
    }
    return game;
  }
  const turnOf = (name: string) => screen.findByRole("region", { name: new RegExp(`${name}'s turn`, "i") });
  const stealButtons = async (name: string) =>
    within(await turnOf(name))
      .getAllByRole("button", { name: /^steal /i })
      .map((b) => b.textContent);

  it("shows the Gift just taken from a Victim as No take-backs, and can't be tapped", async () => {
    const { host, id } = await playing(["Ann", "Bob", "Cat", "Dan"], ["Speaker", "Mug"]);
    await host.command(id, { type: "Steal", playerId: "cat", giftId: "speaker" }); // Ann is up, and can't take it back
    openApp(host, `/games/${id}`);

    const turn = await turnOf("Ann");
    const back = within(turn).getByRole("button", { name: /steal speaker from cat/i });
    expect(back).toBeDisabled();
    expect(back).toHaveTextContent(/no take-backs/i);
    expect(within(turn).getByRole("button", { name: /steal mug from bob/i })).toBeEnabled();
  });

  it("offers a filter once there are more than a few Gifts to steal, by Gift or holder", async () => {
    const players = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal", "Ivy"];
    const opened = ["Mug", "Socks", "Speaker", "Candle", "Puzzle", "Scarf", "Tumbler", "Lamp"];
    const { host, id, user } = await playing(players, opened);
    openApp(host, `/games/${id}`);

    const turn = await turnOf("Ivy");
    expect(await stealButtons("Ivy")).toHaveLength(8);
    const filter = within(turn).getByRole("searchbox", { name: /filter gifts or holders/i });

    await user.type(filter, "LAMP");
    expect(await stealButtons("Ivy")).toEqual(["Steal Lamp from Hal"]);
    await user.clear(filter);
    await user.type(filter, "ann");
    expect(await stealButtons("Ivy")).toEqual(["Steal Mug from Ann"]);
  });

  it("doesn't bother with a filter for a handful of Gifts", async () => {
    const { host, id } = await playing(["Ann", "Bob", "Cat"], ["Mug", "Socks"]);
    openApp(host, `/games/${id}`);

    const turn = await turnOf("Cat");
    expect(within(turn).getAllByRole("button", { name: /^steal /i })).toHaveLength(2);
    expect(within(turn).queryByRole("searchbox")).not.toBeInTheDocument();
  });
});

describe("Call next on the Host's phone", () => {
  /** Ann is up, and Bob and Cat on deck; Dot and Eve wait to be drawn. */
  async function playing() {
    const game = await hosting();
    const { host, id } = game;
    for (const name of ["Ann", "Bob", "Cat", "Dot", "Eve"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
    await host.command(id, { type: "StartGame" });
    return game;
  }
  const players = () => screen.findByRole("list", { name: /^players$/i });

  it("asks before calling someone next, and Cancel leaves the draw alone", async () => {
    const { host, id, user } = await playing();
    openApp(host, `/games/${id}`);

    await user.click(within(await players()).getByRole("button", { name: "Call Eve next" }));
    const ask = screen.getByRole("group", { name: /call eve up next/i });
    expect(ask).toHaveTextContent("Call Eve up next?");
    expect(ask).not.toHaveTextContent(/closes undo/i);

    await user.click(within(ask).getByRole("button", { name: /cancel/i }));
    expect(screen.queryByRole("group", { name: /call eve up next/i })).not.toBeInTheDocument();
    expect((await host.game(id))!.onDeck).toEqual(["bob", "cat"]);

    await user.click(within(await players()).getByRole("button", { name: "Call Eve next" }));
    await user.click(within(screen.getByRole("group", { name: /call eve up next/i })).getByRole("button", { name: /yes, call next/i }));
    await waitFor(async () => expect((await host.game(id))!.onDeck[0]).toBe("eve"));
  });

  it("sets aside someone who has gone home, after asking, so they're not drawn; Back brings them back", async () => {
    const { host, id, user } = await playing();
    openApp(host, `/games/${id}`);

    await user.click(within(await players()).getByRole("button", { name: "Eve has gone home" }));
    const ask = screen.getByRole("group", { name: /eve has gone home\?/i });
    expect(ask).not.toHaveTextContent(/closes undo/i);
    await user.click(within(ask).getByRole("button", { name: "Yes, gone home" }));
    await waitFor(async () => expect((await host.game(id))!.gone).toEqual(["eve"]));
    expect(within(await players()).getByText("Gone home", { selector: ".badge" })).toBeInTheDocument();
    expect(within(await players()).queryByRole("button", { name: "Call Eve next" })).not.toBeInTheDocument();

    await user.click(within(await players()).getByRole("button", { name: "Bring Eve back" }));
    await waitFor(async () => expect((await host.game(id))!.gone).toEqual([]));
  });

  it("says it closes Undo when there's a Pick to undo", async () => {
    const { host, id, user } = await playing();
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
    openApp(host, `/games/${id}`);

    await user.click(within(await players()).getByRole("button", { name: "Call Eve next" }));

    expect(screen.getByRole("group", { name: /call eve up next/i })).toHaveTextContent("Call Eve up next? (closes Undo)");
  });
});
