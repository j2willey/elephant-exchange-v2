import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { browser, openApp, startServer } from "./harness.js";

beforeEach(() => localStorage.clear());

describe("The off-season", () => {
  it("says on the front page that it's resting, and offers a lite party", async () => {
    const { origin } = await startServer({ offSeason: true });
    openApp(browser(origin), "/");

    expect(await screen.findByRole("region", { name: "Resting for the season" })).toHaveTextContent(/resting until next December/i);
    expect(screen.getByRole("link", { name: "Host a lite party" })).toBeInTheDocument();
  });

  it("starts a lite party with no email, and gives the Host a link to keep", async () => {
    const { origin, sent } = await startServer({ offSeason: true });
    const user = userEvent.setup();
    const api = browser(origin);
    openApp(api, "/login?host");

    expect(screen.queryByLabelText("Email address")).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Start a lite party" }));

    const card = await screen.findByRole("region", { name: "Your Host link" });
    expect(card).toHaveTextContent(/\/host-key#/);
    expect((await api.session())?.liteHost).toBe(true);
    expect(sent).toEqual([]);
  });

  it("lets the Host link sign in another device, to the same Games", async () => {
    const { origin } = await startServer({ offSeason: true });
    const laptop = browser(origin);
    const started = await laptop.startLiteHost();
    if (started === "tooMany") throw new Error("refused");
    await laptop.createGame({ name: "Lodge swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });

    const phone = browser(origin);
    openApp(phone, `/host-key#${started.hostKey}`);

    expect(await screen.findByText("Lodge swap")).toBeInTheDocument();
    expect((await phone.session())?.email).toBe(started.email);
  });

  it("tells a guest on the Game's link they can watch, with no email to give", async () => {
    const { origin } = await startServer({ offSeason: true });
    const host = browser(origin);
    await host.startLiteHost();
    const id = await host.createGame({ name: "Lodge swap", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });

    openApp(browser(origin), `/games/${id}`, { welcome: true });

    expect(await screen.findByRole("region", { name: "Watching" })).toHaveTextContent(/nothing to sign in to/i);
    expect(screen.queryByLabelText("Email address")).not.toBeInTheDocument();
  });

  it("leaves Jim a way to sign in by email", async () => {
    const { origin, sent } = await startServer({ offSeason: true, adminEmails: ["jim@example.org"] });
    const user = userEvent.setup();
    openApp(browser(origin), "/login");

    await user.click(await screen.findByRole("button", { name: "Jim? Sign in here" }));
    await user.type(screen.getByLabelText("Email address"), "jim@example.org");
    await user.click(screen.getByRole("button", { name: "Send me a sign-in link" }));

    // His link goes to the server's log, never through the mailer.
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it("is in season unless the server says otherwise", async () => {
    const { origin } = await startServer();
    openApp(browser(origin), "/login?host");

    expect(await screen.findByLabelText("Email address")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start a lite party" })).not.toBeInTheDocument();
  });
});
