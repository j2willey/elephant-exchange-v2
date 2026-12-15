import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { browser, drawInOrder, openApp, startServer } from "./harness.js";

beforeEach(() => localStorage.clear());

/** What the first live game (51 Players, 48 Steals, 81 minutes) taught: pacing, helpers, internet, "have I been called?" */
describe("Guidance for a big party", () => {
  it("is in the Host's Guide: the timing math, who does what, and the internet", async () => {
    const { origin } = await startServer();
    openApp(browser(origin), "/guide");

    const moving = (await screen.findByRole("heading", { name: /keeping it moving/i })).closest("section")!;
    expect(moving).toHaveAttribute("id", "keeping-it-moving");
    expect(moving).toHaveTextContent(/a minute and a half/i);
    expect(moving).toHaveTextContent(/51 Players and 48 Steals took 81 minutes/i);
    expect(moving).toHaveTextContent(/start with one, then speed up/i);

    const team = screen.getByRole("heading", { name: /your team on the day/i }).closest("section")!;
    expect(team).toHaveAttribute("id", "your-team");
    expect(team).toHaveTextContent(/different person from the MC/i);
    expect(team).toHaveTextContent(/spotter/i);
    expect(team).toHaveTextContent(/one extra Co-host or spotter for each extra Player/i);
    expect(team).toHaveTextContent(/swap holders/i);

    expect(document.getElementById("internet")).toHaveTextContent(/phone hotspot/i);
    expect(screen.getByText(/have I been called yet/i)).toBeInTheDocument();
  });

  it("is in the New Game form, linking to the Guide", async () => {
    const { signedIn } = await startServer();
    const host = await signedIn("host@example.com");
    openApp(host);
    await userEvent.setup().click(await screen.findByRole("button", { name: /new game/i }));

    const note = await screen.findByRole("note", { name: /for a big party/i });
    expect(within(note).getByRole("link", { name: /the math/i })).toHaveAttribute("href", "/guide#keeping-it-moving");
    expect(within(note).getByRole("link", { name: /who does what/i })).toHaveAttribute("href", "/guide#your-team");
    expect(within(note).getByRole("link", { name: /more/i })).toHaveAttribute("href", "/guide#internet");
  });

  it("is in Before the party on a new Game's console", async () => {
    const { signedIn } = await startServer();
    const host = await signedIn("host@example.com");
    const id = await host.createGame({ name: "Office swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });
    openApp(host, `/games/${id}`);

    const card = await screen.findByRole("region", { name: /before the party/i });
    expect(within(card).getByRole("note", { name: /for a big party/i })).toHaveTextContent(/2 or 3 turns at once/i);
  });
});

describe("A guest's Players tab during play", () => {
  it("shows who's still to pick first, and who holds what; or A to Z", async () => {
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ name: "Troop swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
    for (const name of ["Ann", "Bob", "Cat", "Dot", "Fay", "Eve"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
    await host.command(id, { type: "StartGame" });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
    openApp(browser(server.origin), `/games/${id}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("tab", { name: /^players$/i }));
    const list = await screen.findByRole("list", { name: "Players" });
    const rows = () => within(list).getAllByRole("listitem").map((li) => li.textContent);
    // Bob is up and whoever is On Deck has been called; Ann, with a gift, goes last.
    await waitFor(() => expect(rows()[0]).toBe("BobUp now"));
    expect(rows().slice(-3)).toEqual(["EveNot called yet", "FayNot called yet", "Ann🎁 Socks"]);
    expect(screen.getByText("5 still to pick · 1 with a gift")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "A–Z" }));
    expect(rows().map((r) => r!.slice(0, 3))).toEqual(["Ann", "Bob", "Cat", "Dot", "Eve", "Fay"]);
  });
});
