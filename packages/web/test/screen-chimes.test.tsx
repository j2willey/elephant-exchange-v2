import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browser, clock, drawInOrder, openApp, startServer } from "./harness.js";

const chimes = vi.hoisted(() => ({
  unlock: vi.fn(() => true),
  playConfirm: vi.fn(),
  playTurn: vi.fn(),
  playFrozen: vi.fn(),
  playTimesUp: vi.fn(),
  playReveal: vi.fn(),
}));
vi.mock("../src/chimes.js", () => chimes);

/** A started Game on the big screen: Ann up first, then Bob, then Cat. */
async function onTheScreen({ maxSteals = 3, turnSeconds = 0 } = {}) {
  const server = await startServer({ draw: drawInOrder });
  const host = await server.signedIn("host@example.com");
  const id = await host.createGame({ name: "Swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals, turnSeconds } });
  for (const name of ["Ann", "Bob", "Cat"]) await host.command(id, { type: "AddPlayer", playerId: name.toLowerCase(), name });
  await host.command(id, { type: "StartGame" });
  return { ...server, host, id, user: userEvent.setup() };
}
const open = async (origin: string, id: string) => {
  openApp(browser(origin), `/games/${id}/screen`);
  await screen.findByText(/up now/i);
};
const sound = () => screen.getByRole("button", { name: /sound (on|off)/i });
const upNowIs = (name: string) => waitFor(() => expect(screen.getByText(/up now/i).nextElementSibling).toHaveTextContent(name));
/** Long enough for any chime a change would set off to have been played. */
const settle = () => new Promise((r) => setTimeout(r, 300));

beforeEach(() => {
  localStorage.clear();
  for (const fn of Object.values(chimes)) fn.mockClear();
});
afterEach(() => localStorage.clear());

describe("Chimes on the big screen", () => {
  it("are off unless the Host turns them on, and play nothing while off", async () => {
    const { origin, host, id } = await onTheScreen();
    await open(origin, id);

    expect(sound()).toHaveTextContent("🔇 Sound off");
    expect(sound()).toHaveAttribute("aria-pressed", "false");
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    await upNowIs("Bob");
    await settle();

    for (const fn of [chimes.playTurn, chimes.playFrozen, chimes.playTimesUp, chimes.playReveal]) expect(fn).not.toHaveBeenCalled();
  });

  it("turn on with a soft chime to say so, are remembered, and then chime when the next Player is up", async () => {
    const { origin, host, id, user } = await onTheScreen();
    await open(origin, id);

    await user.click(sound());
    expect(sound()).toHaveTextContent("🔊 Sound on");
    expect(sound()).toHaveAttribute("aria-pressed", "true");
    expect(chimes.unlock).toHaveBeenCalled();
    expect(chimes.playConfirm).toHaveBeenCalledOnce();
    expect(localStorage.getItem("ee-tv-sound")).toBe("on");

    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    await waitFor(() => expect(chimes.playTurn).toHaveBeenCalledOnce());
  });

  it("never chime as the page opens, even when left on", async () => {
    localStorage.setItem("ee-tv-sound", "on");
    const { origin, id } = await onTheScreen();
    await open(origin, id);
    await settle();

    expect(sound()).toHaveAttribute("aria-pressed", "true");
    for (const fn of [chimes.playTurn, chimes.playFrozen, chimes.playTimesUp, chimes.playReveal]) expect(fn).not.toHaveBeenCalled();
  });

  it("sparkle for a Gift just Frozen, instead of the next-Player chime", async () => {
    localStorage.setItem("ee-tv-sound", "on");
    const { origin, host, id } = await onTheScreen({ maxSteals: 1 });
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    await open(origin, id);

    await host.command(id, { type: "Steal", playerId: "bob", giftId: "g1" });

    await waitFor(() => expect(chimes.playFrozen).toHaveBeenCalledOnce());
    await settle();
    expect(chimes.playTurn).not.toHaveBeenCalled();
  });

  it("stay quiet for an Undo", async () => {
    localStorage.setItem("ee-tv-sound", "on");
    const { origin, host, id } = await onTheScreen();
    await open(origin, id);
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    await waitFor(() => expect(chimes.playTurn).toHaveBeenCalledOnce());

    await host.command(id, { type: "Undo" });
    await upNowIs("Ann");
    await settle();

    expect(chimes.playTurn).toHaveBeenCalledOnce();
  });

  it("ring once when a Player's time runs out", async () => {
    localStorage.setItem("ee-tv-sound", "on");
    const { origin, id } = await onTheScreen({ turnSeconds: 60 });
    await open(origin, id);
    await settle();

    clock.advance(61);
    await waitFor(() => expect(chimes.playTimesUp).toHaveBeenCalledOnce(), { timeout: 2000 });
    clock.advance(10);
    await settle();

    expect(chimes.playTimesUp).toHaveBeenCalledOnce();
  });

  it("play a fanfare when the Worst Gift Vote is revealed", async () => {
    localStorage.setItem("ee-tv-sound", "on");
    const { origin, host, id, signedIn } = await onTheScreen();
    await host.command(id, { type: "OpenGift", playerId: "ann", giftId: "g1", name: "Socks" });
    await host.command(id, { type: "EndGame" });
    await host.setVoteStatus(id, "open");
    openApp(browser(origin), `/games/${id}/screen`);
    await screen.findByRole("button", { name: /sound on/i });
    await settle();
    expect(chimes.playReveal).not.toHaveBeenCalled();

    await (await signedIn("voter@example.com")).vote(id, "g1");
    await host.setVoteStatus(id, "closed");

    await waitFor(() => expect(chimes.playReveal).toHaveBeenCalledOnce());
  });
});

describe("The chimes themselves", () => {
  it("do nothing, without throwing, where there's no Web Audio", async () => {
    const real = await vi.importActual<typeof import("../src/chimes.js")>("../src/chimes.js");
    expect("AudioContext" in window).toBe(false);

    expect(real.unlock()).toBe(false);
    for (const play of [real.playConfirm, real.playTurn, real.playFrozen, real.playTimesUp, real.playReveal]) expect(() => play()).not.toThrow();
  });

  it("play their notes through Web Audio where there is one", async () => {
    const started: number[] = [];
    class FakeContext {
      state = "running";
      currentTime = 0;
      destination = {};
      resume = vi.fn(async () => {});
      createOscillator() {
        return { type: "sine", frequency: { setValueAtTime: vi.fn() }, connect: vi.fn(), start: (t: number) => started.push(t), stop: vi.fn() };
      }
      createGain() {
        return { gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
      }
    }
    vi.stubGlobal("AudioContext", FakeContext);
    vi.resetModules();
    const real = await vi.importActual<typeof import("../src/chimes.js")>("../src/chimes.js");

    expect(real.unlock()).toBe(true);
    real.playTurn();
    expect(started).toHaveLength(2);
    real.playFrozen();
    expect(started).toHaveLength(6);
    vi.unstubAllGlobals();
  });
});
