import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawInOrder, openApp, startServer } from "./harness.js";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => vi.unstubAllGlobals());

/** Ann and Bob were typed in; Dee joined on her phone and goes third. */
async function deeIsThird() {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Troop swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
  for (const name of ["Ann", "Bob"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
  const dee = await server.signedIn("dee@example.com");
  await dee.join(id, "Dee");
  const deeId = (await host.game(id))!.players.find((p) => p.name === "Dee")!.id;
  await host.command(id, { type: "StartGame" });
  await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "socks", name: "Socks" });
  await host.command(id, { type: "OpenGift", playerId: "bob", giftId: "mug", name: "Mug" });
  return { ...server, host, id, dee, deeId, user: userEvent.setup() };
}
const nudge = () => screen.queryByRole("dialog", { name: /pitch your gift/i });

describe("Just opened a Gift, on that Player's phone", () => {
  it("asks if it's not the gift they hoped for, and lets them Pitch it to the Chat right there", async () => {
    const { host, id, dee, deeId, user } = await deeIsThird();
    openApp(dee, `/games/${id}`);
    await screen.findByRole("tab", { name: /gifts/i });
    expect(nudge()).not.toBeInTheDocument();

    await host.command(id, { type: "OpenGift", playerId: deeId, giftId: "hat", name: "Hat" });
    await waitFor(() => expect(nudge()).toBeInTheDocument());
    expect(nudge()).toHaveTextContent(/not the gift you were hoping for\?/i);
    expect(nudge()).toHaveTextContent(/creative pitch about how great your hat is/i);
    expect(nudge()).toHaveTextContent(/maybe somebody will steal it/i);

    await user.click(within(nudge()!).getByRole("button", { name: /pitch it/i }));
    const form = within(nudge()!).getByRole("form", { name: /your pitch for hat/i });
    await user.type(within(form).getByLabelText(/tagline/i), "A PRICELESS HEIRLOOM");
    await user.click(within(form).getByRole("button", { name: /save/i }));

    await waitFor(() => expect(nudge()).not.toBeInTheDocument());
    expect(await screen.findByRole("list", { name: /pitch for hat/i })).toHaveTextContent("A PRICELESS HEIRLOOM");
  });

  it("closes with Not now, and doesn't ask again about that Gift after a reload", async () => {
    const { host, id, dee, deeId, user } = await deeIsThird();
    const { unmount } = openApp(dee, `/games/${id}`);
    await screen.findByRole("tab", { name: /gifts/i });
    await host.command(id, { type: "OpenGift", playerId: deeId, giftId: "hat", name: "Hat" });
    await waitFor(() => expect(nudge()).toBeInTheDocument());

    await user.click(within(nudge()!).getByRole("button", { name: /not now/i }));
    expect(nudge()).not.toBeInTheDocument();

    unmount();
    openApp(dee, `/games/${id}`);
    await screen.findByRole("tab", { name: /gifts/i });
    expect(await screen.findByRole("listitem", { name: "Hat" })).toBeInTheDocument();
    expect(nudge()).not.toBeInTheDocument();
  });

  it("isn't asked of someone who stole their Gift, or of anyone else", async () => {
    const { host, id, dee, deeId } = await deeIsThird();
    openApp(dee, `/games/${id}`);
    await screen.findByRole("tab", { name: /gifts/i });

    await host.command(id, { type: "Steal", playerId: deeId, giftId: "mug", fromPlayerId: "bob" });
    await waitFor(() => expect(screen.getByRole("status", { name: /who's up/i })).toHaveTextContent(/up now:\s*bob/i));
    expect(nudge()).not.toBeInTheDocument();
  });
});
