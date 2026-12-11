import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { browser, drawInOrder, openApp, startServer } from "./harness.js";

/** A big Game's worth of Gifts, in opening order: Dan's Mug, Bob's Socks, Eve's Mug, Ann's Apron and Cat's Candle. */
async function fiveGifts() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });
  const opened = [
    ["Dan", "Mug"],
    ["Bob", "Socks"],
    ["Eve", "Mug"],
    ["Ann", "Apron"],
    ["Cat", "Candle"],
  ] as const;
  for (const [name] of opened) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
  await host.command(id, { type: "AddPlayer", playerId: "fay", name: "Fay" });
  await host.command(id, { type: "StartGame" });
  for (const [i, [name, gift]] of opened.entries()) await host.command(id, { type: "OpenGift", playerId: name.toLowerCase(), giftId: `g${i}`, name: gift });
  openApp(browser(server.origin), `/games/${id}`);
  await screen.findByRole("listitem", { name: "Candle" });
  return { user: userEvent.setup() };
}

/** Each Gift as "Mug (Dan)", top to bottom. */
const listed = () =>
  within(screen.getByRole("list", { name: /^gifts$/i }))
    .getAllByRole("listitem")
    .map((li) => `${li.getAttribute("aria-label")} (${/— (\w+)/.exec(li.textContent ?? "")?.[1]})`);

describe("Sorting the Gifts list", () => {
  it("is in opening order, or A–Z by Gift, or A–Z by holder to find what a friend has", async () => {
    const { user } = await fiveGifts();
    const sort = screen.getByRole("group", { name: /sort the gifts/i });
    expect(listed()).toEqual(["Mug (Dan)", "Socks (Bob)", "Mug (Eve)", "Apron (Ann)", "Candle (Cat)"]);

    await user.click(within(sort).getByRole("button", { name: /gift a–z/i }));
    expect(listed()).toEqual(["Apron (Ann)", "Candle (Cat)", "Mug (Dan)", "Mug (Eve)", "Socks (Bob)"]);

    await user.click(within(sort).getByRole("button", { name: /holder a–z/i }));
    expect(listed()).toEqual(["Apron (Ann)", "Socks (Bob)", "Candle (Cat)", "Mug (Dan)", "Mug (Eve)"]);

    await user.click(within(sort).getByRole("button", { name: /opened/i }));
    expect(listed()[0]).toBe("Mug (Dan)");
  });

  it("still puts Starred Gifts first", async () => {
    const { user } = await fiveGifts();
    await user.click(within(screen.getByRole("group", { name: /sort the gifts/i })).getByRole("button", { name: /holder a–z/i }));
    await user.click(screen.getByRole("button", { name: /star socks/i }));
    expect(listed()).toEqual(["Socks (Bob)", "Apron (Ann)", "Candle (Cat)", "Mug (Dan)", "Mug (Eve)"]);
  });
});

describe("Hiding the Frozen Gifts on a phone", () => {
  /** Players Ann to the last given, each opening a Gift named after them ("Ann's mug"), in order; one Steal Freezes a Gift. */
  async function opened(count: number) {
    const names = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal", "Ivy", "Jo", "Kim", "Lou", "Max"].slice(0, count + 1);
    const server = await startServer({ draw: drawInOrder });
    const host = await server.signedIn("host@example.com");
    const id = await host.createGame({ options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 1 } });
    for (const name of names) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
    await host.command(id, { type: "StartGame" });
    for (const name of names.slice(0, count)) {
      await host.command(id, { type: "OpenGift", playerId: name.toLowerCase(), giftId: name.toLowerCase(), name: `${name}'s mug` });
    }
    openApp(browser(server.origin), `/games/${id}`);
    await screen.findByRole("listitem", { name: `${names[count - 1]}'s mug` });
    return { host, id, last: names[count]!.toLowerCase(), user: userEvent.setup() };
  }
  const gifts = () =>
    within(screen.getByRole("list", { name: /^gifts$/i }))
      .getAllByRole("listitem")
      .map((li) => li.getAttribute("aria-label"));
  const hideFrozen = () => screen.queryByRole("button", { name: /hide frozen/i });

  it("isn't offered until a Gift is Frozen", async () => {
    await opened(4);
    expect(gifts()).toHaveLength(4);
    expect(hideFrozen()).not.toBeInTheDocument();
  });

  it("hides the Frozen Gifts and brings them back, saying how many", async () => {
    const { host, id, last, user } = await opened(4);
    await host.command(id, { type: "Steal", playerId: last, giftId: "bob" }); // Bob's mug: Frozen

    const toggle = await screen.findByRole("button", { name: /hide frozen \(1\)/i });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(gifts()).toEqual(["Ann's mug", "Cat's mug", "Dan's mug"]);

    await user.click(toggle);
    expect(gifts()).toEqual(["Ann's mug", "Bob's mug", "Cat's mug", "Dan's mug"]);
  });

  it("never hides a Gift once the Game is over", async () => {
    const { host, id, last, user } = await opened(4);
    await host.command(id, { type: "Steal", playerId: last, giftId: "bob" });
    await user.click(await screen.findByRole("button", { name: /hide frozen/i }));
    expect(gifts()).toHaveLength(3);

    await host.command(id, { type: "EndGame" });

    await waitFor(() => expect(gifts()).toHaveLength(4));
    expect(hideFrozen()).not.toBeInTheDocument();
  });

  it("offers a search box once there are more than 10 Gifts, by Gift or holder", async () => {
    const { host, id, last, user } = await opened(11);
    const search = () => screen.queryByRole("searchbox", { name: /filter gifts or holders/i });
    expect(search()).toBeInTheDocument();

    await user.type(search()!, "KIM'S");
    expect(gifts()).toEqual(["Kim's mug"]);

    await host.command(id, { type: "Steal", playerId: last, giftId: "ann" }); // Ann's mug, now held by Lou
    await user.clear(search()!);
    await user.type(search()!, "lou");
    await waitFor(() => expect(gifts()).toEqual(["Ann's mug"]));
  });

  it("says so, not a blank list, when every opened Gift is Frozen and they're hidden", async () => {
    const { host, id, last, user } = await opened(1);
    await host.command(id, { type: "Steal", playerId: last, giftId: "ann" }); // Ann's mug: Frozen, the only one

    await user.click(await screen.findByRole("button", { name: /hide frozen \(1\)/i }));
    expect(screen.getByText("All opened gifts are Frozen.")).toBeInTheDocument();
    expect(screen.queryByText(/no gifts match/i)).not.toBeInTheDocument();
  });

  it("says every opened Gift is Frozen in a big Game too, and No gifts match only for a search", async () => {
    const { host, id, last, user } = await opened(11);
    // Each Victim steals the next Gift along, so all 11 end up Frozen.
    const thieves = [last, "ann", "bob", "cat", "dan", "eve", "fay", "gus", "hal", "ivy", "jo"];
    const gifts = ["ann", "bob", "cat", "dan", "eve", "fay", "gus", "hal", "ivy", "jo", "kim"];
    for (const [i, thief] of thieves.entries()) await host.command(id, { type: "Steal", playerId: thief, giftId: gifts[i]! });

    await user.click(await screen.findByRole("button", { name: /hide frozen \(11\)/i }));
    expect(screen.getByText("All opened gifts are Frozen.")).toBeInTheDocument();
    expect(screen.queryByText(/no gifts match/i)).not.toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: /filter gifts or holders/i }), "zebra");
    expect(screen.getByText("No gifts match.")).toBeInTheDocument();
    expect(screen.queryByText(/all opened gifts are frozen/i)).not.toBeInTheDocument();
  });

  it("has no search box for a handful of Gifts", async () => {
    await opened(4);
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });
});
