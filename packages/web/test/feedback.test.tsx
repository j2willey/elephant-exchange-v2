import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browser, drawInOrder, onTab, openApp, startServer } from "./harness.js";

/** A laptop: wide enough for the two-column Host console. */
function screenWidth(wide: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: wide && query.includes("min-width"), media: query, addEventListener() {}, removeEventListener() {} }));
}
beforeEach(() => screenWidth(true));
afterEach(() => vi.unstubAllGlobals());

async function finishedParty() {
  const server = await startServer({ draw: drawInOrder, adminEmails: ["boss@example.org"] });
  const host = await server.signedIn("ann@example.org");
  const id = await host.createGame({ name: "Office party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3, rosterMode: "self" } });
  const guest = await server.signedIn("gus@example.org");
  await guest.join(id, "Gus");
  for (const p of ["b", "c"]) await host.command(id, { type: "AddPlayer", playerId: p, name: p.toUpperCase() });
  await host.command(id, { type: "StartGame" });
  return { ...server, host, guest, id, user: userEvent.setup() };
}

describe("Asking how it went", () => {
  it("asks the Host on the console once they end the Game, and thanks them", async () => {
    const { host, id, user, signedIn } = await finishedParty();
    openApp(host, `/games/${id}`);
    await screen.findByRole("region", { name: /participants/i });
    expect(screen.queryByRole("form", { name: /how did it go/i })).not.toBeInTheDocument();

    await host.command(id, { type: "EndGame" });
    const ask = await screen.findByRole("form", { name: /how did it go/i });
    expect(within(ask).getByRole("button", { name: /send/i })).toBeDisabled();
    await user.click(within(ask).getByRole("radio", { name: /^4 stars/i }));
    await user.click(within(ask).getByRole("radio", { name: /^yes$/i }));
    await user.type(within(ask).getByLabelText(/anything to add/i), "The TV view was a hit");
    await user.click(within(ask).getByRole("button", { name: /send/i }));

    expect(await screen.findByText(/jim reads every answer/i)).toBeInTheDocument();
    const said = await (await signedIn("boss@example.org")).adminFeedback();
    expect(said !== "notFound" && said.items[0]).toMatchObject({ kind: "host", rating: 4, again: "yes", comment: "The TV view was a hit" });
  });

  it("asks a guest on their phone for a thumbs up once it's over and the vote is closed", async () => {
    screenWidth(false);
    const { host, guest, id, user, signedIn } = await finishedParty();
    await host.command(id, { type: "EndGame" });
    await host.setVoteStatus(id, "open");
    openApp(guest, `/games/${id}`);
    await onTab(/gifts/i);
    await screen.findByRole("region", { name: /worst gift vote/i });
    expect(screen.queryByRole("region", { name: /did you enjoy it/i })).not.toBeInTheDocument();

    await host.setVoteStatus(id, "closed");
    const ask = await screen.findByRole("region", { name: /did you enjoy it/i });
    await user.click(within(ask).getByRole("button", { name: /yes/i }));
    await user.type(await screen.findByLabelText(/anything to add/i), "So fun");
    await user.click(screen.getByRole("button", { name: /^send$/i }));

    await waitFor(async () => {
      const said = await (await signedIn("boss@example.org")).adminFeedback();
      expect(said !== "notFound" && said.items[0]).toMatchObject({ kind: "guest", thumbs: "up", comment: "So fun" });
    });
  });

  it("takes a message from a signed-in Host, via the link at the foot of their home, and shows it all on the admin's Feedback page", async () => {
    const { signedIn } = await startServer({ adminEmails: ["boss@example.org"] });
    const user = userEvent.setup();
    openApp(await signedIn("ann@example.org"));

    await user.click(await screen.findByRole("link", { name: /questions\? contact jim/i }));
    const box = await screen.findByRole("form", { name: /contact jim/i });
    expect(box).toHaveTextContent(/jim can reply to the email you signed in with/i);
    expect(box).not.toHaveTextContent(/ann@example.org/); // never printed: it would be in every screenshot
    await user.type(within(box).getByRole("textbox"), "A dark mode, please");
    await user.click(within(box).getByRole("button", { name: /send to jim/i }));
    expect(await within(box).findByRole("status")).toHaveTextContent(/thanks/i);

    openApp(await signedIn("boss@example.org"), "/admin/feedback");
    const list = await screen.findByRole("list", { name: /what people said/i });
    expect(list).toHaveTextContent(/message.*ann@example.org.*a dark mode, please.*reply to ann@example.org/i);
  });
});

describe("Contacting Jim", () => {
  it("is a link at the foot of the front page, for a visitor who isn't signed in, with an address for a reply if they like", async () => {
    const { origin, signedIn } = await startServer({ adminEmails: ["boss@example.org"] });
    const user = userEvent.setup();
    openApp(browser(origin));

    await user.click(await screen.findByRole("link", { name: /questions\? contact jim/i }));
    const form = await screen.findByRole("form", { name: /contact jim/i });
    await user.type(within(form).getByLabelText(/what|question|idea/i, { selector: "textarea" }), "Does it work for 200 people?");
    await user.type(within(form).getByLabelText(/your email, if you'd like a reply/i), "planner@example.com");
    await user.click(within(form).getByRole("button", { name: /send to jim/i }));
    expect(await within(form).findByRole("status")).toHaveTextContent(/thanks.*get back to you/i);

    openApp(await signedIn("boss@example.org"), "/admin/feedback");
    const list = await screen.findByRole("list", { name: /what people said/i });
    expect(list).toHaveTextContent(/does it work for 200 people\?/i);
    expect(within(list).getByRole("link", { name: "planner@example.com" })).toHaveAttribute("href", "mailto:planner@example.com");
  });

  it("isn't at the foot of a Game's pages, so a guest's phone and the big screen stay uncluttered", async () => {
    const { signedIn } = await startServer();
    const host = await signedIn("host@example.com");
    const id = await host.createGame({ name: "Party", options: { ...RECOMMENDED_OPTIONS } });
    openApp(host, `/games/${id}`);
    await screen.findByRole("heading", { name: "Party" });
    expect(screen.queryByRole("link", { name: /contact jim/i })).not.toBeInTheDocument();
  });
});

describe("Testimonials", () => {
  it("asks a Host who wrote a comment whether it may be quoted, and under what name", async () => {
    const { host, id, user, signedIn } = await finishedParty();
    await host.command(id, { type: "EndGame" });
    openApp(host, `/games/${id}`);
    const ask = await screen.findByRole("form", { name: /how did it go/i });
    expect(within(ask).queryByRole("checkbox", { name: /quote this/i })).not.toBeInTheDocument(); // nothing to quote yet

    await user.click(within(ask).getByRole("radio", { name: /^5 stars/i }));
    await user.type(within(ask).getByLabelText(/anything to add/i), "Best party in years");
    await user.click(within(ask).getByRole("checkbox", { name: /you may quote this on the elephant exchange website/i }));
    await user.type(within(ask).getByLabelText(/name to show with it/i), "Ann R., office manager");
    await user.click(within(ask).getByRole("button", { name: /send/i }));
    await screen.findByText(/jim reads every answer/i);

    const said = await (await signedIn("boss@example.org")).adminFeedback();
    expect(said !== "notFound" && said.items[0]).toMatchObject({ quoteOk: true, quoteName: "Ann R., office manager", published: false });
  });

  it("go on the front page once the admin puts them there, and come off again", async () => {
    const { host, id, user, signedIn, origin } = await finishedParty();
    await host.command(id, { type: "EndGame" });
    await host.giveFeedback(id, { rating: 5, comment: "Best party in years", quoteOk: true, quoteName: "Ann R." });
    const admin = await signedIn("boss@example.org");
    openApp(admin, "/admin/feedback");

    const item = (await screen.findByText(/best party in years/i)).closest("li")!;
    expect(item).toHaveTextContent(/may be quoted as “ann r\.”/i);
    await user.click(within(item).getByRole("button", { name: /put it on the website/i }));
    await within(item).findByRole("button", { name: /take it off the website/i });
    expect(await admin.testimonials()).toEqual([]); // published, but testimonials aren't switched on yet
    expect(item.closest("section")).toHaveTextContent(/testimonials are switched off/i);

    openApp(admin, "/admin");
    const switches = await screen.findByRole("region", { name: /front page/i });
    expect(switches).toHaveTextContent(/1 quote approved/i);
    await user.click(within(switches).getByRole("checkbox", { name: /show testimonials/i }));
    await waitFor(() => expect(within(switches).getByRole("checkbox", { name: /show testimonials/i })).toBeChecked());
    expect(await admin.testimonials()).toEqual([{ quote: "Best party in years", name: "Ann R.", kind: "host", rating: 5 }]);

    openApp(browser(origin));
    const shown = await screen.findByRole("region", { name: /what people say/i });
    expect(shown).toHaveTextContent(/“best party in years”.*ann r\., host/i);
  });

  it("take turns on the front page, one at a time, with a dot to pick each", async () => {
    const { host, guest, id, user, signedIn, origin } = await finishedParty();
    await host.command(id, { type: "EndGame" });
    await host.giveFeedback(id, { rating: 5, comment: "Best party in years", quoteOk: true, quoteName: "Ann R." });
    await guest.giveFeedback(id, { thumbs: "up", comment: "So much fun", quoteOk: true, quoteName: "Gus" });
    const admin = await signedIn("boss@example.org");
    const said = await admin.adminFeedback();
    for (const item of said === "notFound" ? [] : said.items) await admin.publishFeedback(item.id, true);
    await admin.adminSetFrontPage("testimonials", true);

    openApp(browser(origin));
    const shown = await screen.findByRole("region", { name: /what people say/i });
    expect(within(shown).getAllByRole("figure")).toHaveLength(1);
    const first = within(shown).getByRole("figure").textContent;
    expect(within(shown).getByRole("button", { name: /quote 1 of 2/i })).toHaveAttribute("aria-current", "true");
    await user.click(within(shown).getByRole("button", { name: /quote 2 of 2/i }));
    const second = within(shown).getByRole("figure").textContent;
    expect(second).not.toBe(first);
    expect([first, second].join(" ")).toMatch(/best party in years.*so much fun|so much fun.*best party in years/i);
  });

  it("aren't on the front page until one is published", async () => {
    const { origin } = await startServer();
    openApp(browser(origin));
    await screen.findByRole("region", { name: /how it works/i });
    expect(screen.queryByRole("region", { name: /what people say/i })).not.toBeInTheDocument();
  });
});
