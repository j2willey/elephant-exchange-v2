import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { browser, drawInOrder, openApp, startServer } from "./harness.js";

/** Two Turns at once, seven Players: Ann and Bob up, Cat and Dee On Deck, Eve the heads-up after them. */
async function twoAtOnce() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Lodge swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 2 } });
  for (const name of ["Ann", "Bob", "Cat", "Dee", "Eve", "Fay", "Luke, Lodge Chief, the one the only great Chief"]) {
    await host.command(id, { type: "AddPlayer", playerId: name.slice(0, 3).toLowerCase(), name });
  }
  await host.command(id, { type: "StartGame" });
  openApp(browser(server.origin), `/games/${id}/screen`);
  await screen.findByRole("banner");
  return { ...server, host, id };
}

const strip = () => screen.findByRole("region", { name: /who's up/i });
const group = async (label: RegExp) => (await screen.findByText(label)).nextElementSibling as HTMLElement;

afterEach(() => localStorage.clear());

describe("Who's up, on the big screen", () => {
  it("shows who's up with their timers, the next one for each Turn On Deck, and one more as a heads-up", async () => {
    await twoAtOnce();
    await strip();
    expect(await group(/^up now$/i)).toHaveTextContent(/ann.*bob/i);
    expect(within(await group(/^up now$/i)).getAllByRole("timer")).toHaveLength(2);
    expect(await group(/^on deck$/i)).toHaveTextContent(/cat.*dee/i);
    expect(await group(/^then$/i)).toHaveTextContent(/^eve$/i);
  });

  it("stays up on the Rules, the Catalog and the QR code, so the room still knows who's next", async () => {
    const { host, id } = await twoAtOnce();
    for (const mode of ["rules", "catalog", "qr"] as const) {
      await host.setScreen(id, mode);
      await waitFor(() => expect(document.querySelector(mode === "rules" ? ".rules" : mode === "qr" ? ".join-big" : ".catalog, .now")).not.toBeNull());
      expect(await strip()).toHaveTextContent(/up now.*ann.*on deck.*cat/i);
    }
  });

  it("gives a long name a smaller size, with the whole name in its tooltip", async () => {
    const { host, id } = await twoAtOnce();
    await host.command(id, { type: "CallNext", playerId: "luk" });
    await waitFor(async () => expect(await group(/^on deck$/i)).toHaveTextContent(/luke, lodge chief/i));
    const long = within(await group(/^on deck$/i)).getByTitle("Luke, Lodge Chief, the one the only great Chief");
    expect(long).toHaveAttribute("data-long");
  });

  it("lets the Host make the text smaller or larger, remembered on this screen", async () => {
    await twoAtOnce();
    const user = userEvent.setup();
    const size = await screen.findByRole("group", { name: /text size/i });
    await user.click(within(size).getByRole("button", { name: /larger text/i }));
    expect(size).toHaveTextContent("115%");
    expect(document.querySelector<HTMLElement>(".screen")!.style.getPropertyValue("--screen-scale")).toBe("1.15");
    expect(localStorage.getItem("ee-tv-size")).toBe("1.15");
    for (let i = 0; i < 10; i++) {
      const smaller = within(size).getByRole("button", { name: /smaller text/i });
      if (smaller.hasAttribute("disabled")) break;
      await user.click(smaller);
    }
    expect(size).toHaveTextContent("70%");
    expect(within(size).getByRole("button", { name: /smaller text/i })).toBeDisabled();
  });
});
