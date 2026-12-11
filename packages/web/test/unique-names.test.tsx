import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawInOrder, openApp, startServer } from "./harness.js";

/** The test browser has no screen size of its own: wide is a laptop, narrow a phone. */
function screenWidth(wide: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: wide && query.includes("min-width"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
}
afterEach(() => vi.unstubAllGlobals());

async function hosting(players: string[] = []) {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Acme Holiday Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });
  for (const name of players) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase().replace(/\W/g, ""), name });
  return { ...server, host, id, user: userEvent.setup() };
}
const names = async (host: Awaited<ReturnType<typeof hosting>>["host"], id: string) => (await host.game(id))?.players.map((p) => p.name);

describe("A second Jim, from the Host's console", () => {
  for (const [device, wide, box, button] of [
    ["the laptop", true, /participant's name/i, /^add$/i],
    ["the phone", false, /player's name/i, /add player/i],
  ] as const) {
    it(`keeps the name in the box and asks for an initial, on ${device}`, async () => {
      screenWidth(wide);
      const { host, id, user } = await hosting(["Jim"]);
      openApp(host, `/games/${id}`);

      const input = await screen.findByLabelText(box);
      await user.type(input, "jim");
      await user.click(screen.getByRole("button", { name: button }));
      expect(await screen.findByRole("alert")).toHaveTextContent("There's already a Jim playing. To tell them apart, add a last initial, like jim W.");
      expect(input).toHaveValue("jim");

      await user.type(input, " W.");
      await user.click(screen.getByRole("button", { name: button }));
      await screen.findByText("jim W.");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(await names(host, id)).toEqual(["Jim", "jim W."]);
    });
  }

  it("names the ones a pasted list skips, in case one is someone else", async () => {
    screenWidth(true);
    const { host, id, user } = await hosting(["Jim"]);
    openApp(host, `/games/${id}`);
    await user.click(await screen.findByRole("button", { name: /paste a list/i }));
    await user.click(screen.getByLabelText(/names, one per line/i));
    await user.paste("JIM\nJane\njane ");
    expect(screen.getByText(/2 names are already on the list/i)).toHaveTextContent(/JIM, jane\. If any is someone else with the same name, add an initial/);
  });
});

describe("Sorting the Players A to Z", () => {
  it("puts close names side by side, and goes back to the order they were added", async () => {
    screenWidth(true);
    const { host, id, user } = await hosting(["Zoe", "jim", "Ann", "Jim B.", "Bob"]);
    openApp(host, `/games/${id}`);
    const list = await screen.findByRole("region", { name: /participants/i });
    const shown = () => within(list).getAllByRole("listitem").map((li) => li.getAttribute("aria-label")!.split(" ")[0]);
    await within(list).findByText("Zoe");
    expect(shown()).toEqual(["Zoe", "jim", "Ann", "Jim", "Bob"]);

    const sorts = within(list).getByRole("group", { name: /sort the players/i });
    await user.click(within(sorts).getByRole("button", { name: "A–Z" }));
    expect(shown()).toEqual(["Ann", "Bob", "jim", "Jim", "Zoe"]);
    await user.click(within(sorts).getByRole("button", { name: "As added" }));
    expect(shown()).toEqual(["Zoe", "jim", "Ann", "Jim", "Bob"]);
  });
});
