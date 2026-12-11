import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createApi, ServerBusy } from "../src/api.js";
import { browser, openApp, startServer } from "./harness.js";

const PARTY2 = "https://party2.elephantexchange.app";

// A break-glass overflow server for a December rush (the server's OVERFLOW_URL and PEER_URLS).
describe("An overflow server", () => {
  it("is offered beside the busy message when a new Game is turned away", async () => {
    const { signedIn } = await startServer({ overload: { maxScreens: 0 }, overflowUrl: PARTY2 });
    openApp(await signedIn("host@example.com"));
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /new game/i }));
    await user.click(await screen.findByRole("button", { name: /use recommended settings/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/very busy right now/i);
    expect(screen.getByRole("link", { name: /start your party on our overflow server instead/i })).toHaveAttribute("href", PARTY2);
  });

  it("is offered when a demo is turned away", async () => {
    const { signedIn } = await startServer({ overload: { maxScreens: 0 }, overflowUrl: PARTY2 });
    openApp(await signedIn("host@example.com"));
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /try a demo/i }));
    await user.click(screen.getByRole("button", { name: /create demo game/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/very busy right now/i);
    expect(screen.getByRole("link", { name: /start your party on our overflow server instead/i })).toHaveAttribute("href", PARTY2);
  });

  it("isn't mentioned when there's none", async () => {
    const { signedIn } = await startServer({ overload: { maxScreens: 0 } });
    openApp(await signedIn("host@example.com"));
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /try a demo/i }));
    await user.click(screen.getByRole("button", { name: /create demo game/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/very busy right now/i);
    expect(screen.queryByRole("link", { name: /overflow server/i })).not.toBeInTheDocument();
  });

  it("carries a safe overflow address on ServerBusy, and drops anything else", async () => {
    const busyWith = (body: unknown) => createApi(async () => new Response(JSON.stringify(body), { status: 503 }));
    const caught = (api: ReturnType<typeof createApi>) => api.startVisitor().catch((e: unknown) => e);
    const withUrl = await caught(busyWith({ error: "busy", overflowUrl: PARTY2 }));
    expect(withUrl).toBeInstanceOf(ServerBusy);
    expect((withUrl as ServerBusy).overflowUrl).toBe(PARTY2);
    expect(((await caught(busyWith({ error: "busy", overflowUrl: "javascript:alert(1)" }))) as ServerBusy).overflowUrl).toBeUndefined();
    expect(((await caught(busyWith({ error: "busy" }))) as ServerBusy).overflowUrl).toBeUndefined();
  });

  it("takes a phone opening a Game another server holds straight there", async () => {
    const { origin } = await startServer({ peerUrls: { b: PARTY2 } });
    const redirect = vi.fn();
    openApp(browser(origin, { redirect }), "/games/b.abc");
    await vi.waitFor(() => expect(redirect).toHaveBeenCalledWith(`${PARTY2}/games/b.abc`));
  });

  it("goes nowhere for a Game that's simply not found, or a redirect that isn't a web address", async () => {
    const redirect = vi.fn();
    const notFound = (body: unknown) => createApi(async () => new Response(JSON.stringify(body), { status: 404 }), { redirect });
    expect(await notFound({ error: "Game not found" }).game("a.nope")).toBeUndefined();
    expect(await notFound({ error: "Game not found", redirect: "javascript:alert(1)" }).game("b.abc")).toBeUndefined();
    expect(await createApi(async () => new Response("nope", { status: 404 }), { redirect }).game("a.nope")).toBeUndefined();
    expect(redirect).not.toHaveBeenCalled();
  });
});
