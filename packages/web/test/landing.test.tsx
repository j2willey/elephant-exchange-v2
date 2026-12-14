import { RECOMMENDED_OPTIONS } from "@elephant/rules";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { browser, openApp, startServer } from "./harness.js";

describe("The landing page", () => {
  beforeEach(() => localStorage.clear());

  it("tells a visitor what the app is, each problem it helps with beside how, and how it works, with the ways in", async () => {
    const { origin } = await startServer();
    openApp(browser(origin));

    const hero = await screen.findByRole("region", { name: /what it is/i });
    expect(hero).toHaveTextContent(/white elephant gift swap/i);
    expect(hero).toHaveTextContent(/decide from their seats and turns move faster/i);
    expect(within(hero).getByRole("link", { name: /^try a demo$/i })).toHaveAttribute("href", "/try");
    expect(within(hero).getByRole("link", { name: /^create a new game$/i })).toHaveAttribute("href", "/login?host");
    expect(within(hero).getByRole("link", { name: /have your game's link/i })).toHaveAttribute("href", "/join");
    expect(hero).toHaveTextContent(/invited to a swap\? bring one wrapped gift; there's nothing else to do/i);
    // When to host, said where the decision is made: a few days ahead, not the morning of.
    expect(hero).toHaveTextContent(/best created a few days before the party, so guests can sign up ahead/i);
    expect(screen.getByRole("region", { name: /how it works/i })).toHaveTextContent(/create a game a few days ahead/i);
    expect(within(hero).getByRole("link", { name: /more for guests/i })).toHaveAttribute("href", "#invited");

    // Big rooms first: small groups aren't turned away (New Game has simpler settings), but the front page doesn't pitch them.
    expect(screen.queryByRole("link", { name: /living-room|small group/i })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: /how it works/i })).toHaveTextContent(/made for big rooms/i);
    expect(screen.getByRole("main")).not.toHaveTextContent(/family|living room/i);
    expect(screen.getByRole("link", { name: /one-minute version/i })).toHaveAttribute("href", "/guided/host-quick?autoplay");

    // Who signs in, and who doesn't.
    expect(screen.getByRole("region", { name: /sound familiar/i })).toHaveTextContent(
      /watch from the QR code with no sign-in.*only the host, and guests who'd like to post or vote, sign in/i,
    );

    // Each problem in the same row as its answer.
    const rows = within(screen.getByRole("region", { name: /sound familiar/i })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/wanders the room.*turns move faster/i),
      expect.stringMatching(/from the back.*back row sees what the front row sees/i),
      expect.stringMatching(/stolen twice.*keeps track of the rules/i),
      expect.stringMatching(/drifted off.*whole room stays in it/i),
    ]);
    expect(screen.getByRole("region", { name: /sound familiar/i })).toHaveTextContent(/nothing to install/i);
    expect(screen.getByRole("region", { name: /how it works/i })).toHaveTextContent(/create a game.*scoreboard on the big screen.*call names.*guests follow along on their phones/i);
    expect(screen.getByRole("region", { name: /how it works/i })).toHaveTextContent(/guests' phones can't change the game: only you and your co-hosts can/i);
    expect(screen.getByRole("link", { name: /read the host's guide/i })).toHaveAttribute("href", "/guide");
    expect(screen.getByRole("link", { name: /three tips for before the party/i })).toHaveAttribute("href", "/guide#before-the-party");
  });

  it("keeps the hero's lede to two short sentences, so the ways in stay above the fold on a phone", async () => {
    const { origin } = await startServer();
    const { container } = openApp(browser(origin));
    await screen.findByRole("region", { name: /what it is/i });

    const lede = container.querySelector(".landing-hero .landing-lede")!.textContent!.replace(/\s+/g, " ").trim();
    const sentences = lede.split(/(?<=[.!?])\s+/);
    expect(sentences).toHaveLength(2);
    const words = lede.split(" ").length;
    expect(words).toBeGreaterThanOrEqual(30);
    expect(words).toBeLessThanOrEqual(45);
    // The public wording rule (CLAUDE.md): it adds to the party's own swap, everyone sees, phones are optional and
    // never lead a sentence, and claims stay modest.
    expect(lede).toMatch(/adds a big screen to your swap/i);
    expect(lede).toMatch(/the whole room sees/i);
    expect(lede).toMatch(/decide from their seats and turns move faster/i);
    expect(lede).toMatch(/guests are welcome to follow along/i);
    expect(lede).toMatch(/photos/i);
    expect(lede).toMatch(/optional/i);
    for (const sentence of sentences) expect(sentence).not.toMatch(/^(your )?phones?\b/i);
    expect(lede).not.toMatch(/needs? (a )?phone|everyone needs|no more|perfect/i);
  });

  it("opens How it works with a sketch of the laptop, the big screen and the phones, before the steps", async () => {
    const { origin } = await startServer();
    openApp(browser(origin));

    const how = await screen.findByRole("region", { name: /how it works/i });
    const sketch = within(how).getByRole("img", { name: /host.*laptop.*big screen.*phones.*optional/i });
    const steps = within(how).getByRole("list");
    expect(sketch.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("links to the guided tour playing by itself, under the start buttons and in How it works", async () => {
    const { origin } = await startServer();
    openApp(browser(origin));

    const hero = await screen.findByRole("region", { name: /what it is/i });
    expect(within(hero).getByRole("link", { name: /watch a swap play out/i })).toHaveAttribute("href", "/guided/happy-path?autoplay");
    const how = screen.getByRole("region", { name: /how it works/i });
    expect(within(how).getByRole("link", { name: /watch a swap play out/i })).toHaveAttribute("href", "/guided/happy-path?autoplay");
  });

  it("leaves the rest to other pages: no sample scoreboard, sign-in form, code box or note from Jim on it", async () => {
    const { origin } = await startServer();
    openApp(browser(origin));
    await screen.findByRole("region", { name: /what it is/i });

    expect(screen.queryByRole("img", { name: /scoreboard on the party's big screen/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("form", { name: /open a game/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /a note from jim/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /about elephant exchange/i })).toHaveAttribute("href", "/about");
  });

  it("leads with Create a New Game on a button, Try a Demo beside it, and watching a swap a link under them", async () => {
    const { origin } = await startServer();
    openApp(browser(origin));
    const hero = await screen.findByRole("region", { name: /what it is/i });
    const ways = within(hero).getAllByRole("link", { name: /watch a swap|demo|new game/i });
    expect(ways.map((b) => [b.textContent, b.classList.contains("button"), b.classList.contains("secondary-button")])).toEqual([
      ["Create a New Game", true, false],
      ["Try a Demo", true, true],
      ["▶ Watch a swap play out", false, false],
    ]);
    expect(ways[0]).toHaveAttribute("href", "/login?host");
    expect(ways[2]).toHaveAttribute("href", "/guided/happy-path?autoplay");
    expect(hero).toHaveTextContent(/about five minutes, pause any time/i);
  });

  it("leads a signed-in Host's home with Create a New Game, Try a Demo beside it", async () => {
    const { signedIn } = await startServer();
    openApp(await signedIn("host@example.com"));
    await screen.findByRole("button", { name: /^create a new game$/i });
    const home = screen.getAllByRole("button", { name: /^(create a new game|try a demo)$/i });
    expect(home.map((b) => [b.textContent, b.classList.contains("secondary")])).toEqual([
      ["▶ Create a New Game", false],
      ["Try a Demo", true],
    ]);
  });

  it("has Sign in on a button in the top bar for someone signed out", async () => {
    const { origin } = await startServer();
    openApp(browser(origin));
    await screen.findByRole("region", { name: /what it is/i });
    const signIn = screen.getByRole("link", { name: /^sign in$/i });
    expect(signIn).toHaveAttribute("href", "/login");
    expect(signIn).toHaveClass("button", "secondary-button");
  });

  it("shows the three things before the party, in short, beside the form for someone signing in to host, not to someone just signing in", async () => {
    const { origin } = await startServer();
    openApp(browser(origin), "/login?host");
    await screen.findByRole("heading", { name: /sign in to create a game/i });
    expect(screen.getByText(/step 1 of 2/i)).toBeInTheDocument();
    const tips = screen.getByRole("region", { name: /before the party/i });
    for (const thing of [/set up the game ahead of time/i, /send the link/i, /optional, but recommended: bring 2 to 5 extra gifts/i]) expect(within(tips).getByText(thing)).toBeInTheDocument();
    expect(tips).toHaveTextContent(/nobody goes home stuck with the one gift nobody wanted.*good memory of the swap/i);
    expect(within(tips).getByRole("group", { name: /remind me/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /read the host's guide/i })).toHaveAttribute("href", "/guide");
    cleanup();

    openApp(browser(origin), "/login");
    await screen.findByRole("heading", { name: /sign in to host a game/i });
    expect(screen.queryByRole("region", { name: /before the party/i })).not.toBeInTheDocument();
  });

  it("sends Create a New Game to signing in", async () => {
    const { origin } = await startServer();
    openApp(browser(origin));
    await userEvent.setup().click(await screen.findByRole("link", { name: /^create a new game$/i }));

    expect(await screen.findByRole("heading", { name: /sign in to create a game/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
  });

  for (const [what, typed] of [
    ["the link", (origin: string, id: string) => `${origin}/games/${id}`],
    ["the code", (_: string, id: string) => ` ${id} `],
  ] as const) {
    it(`opens a Game from ${what} the Host sent`, async () => {
      const { origin, signedIn } = await startServer();
      const host = await signedIn("host@example.com");
      const id = await host.createGame({ name: "Acme Holiday Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });
      const user = userEvent.setup();
      openApp(browser(origin));

      await user.click(await screen.findByRole("link", { name: /have your game's link/i }));
      const join = await screen.findByRole("form", { name: /open a game/i });
      await user.type(within(join).getByLabelText(/game link/i), typed("http://localhost:3000", id));
      await user.click(within(join).getByRole("button", { name: /open/i }));

      expect(await screen.findByText(/acme holiday party/i)).toBeInTheDocument();
    });
  }

  it("opens a Game from the party keyword a guest types on the front page, exactly as the Host wrote it", async () => {
    const { origin, signedIn } = await startServer();
    const host = await signedIn("host@example.com");
    const id = await host.createGame({ name: "Acme Holiday Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });
    expect(await host.setKeyword(id, "Saklan")).toMatchObject({ ok: true });
    const user = userEvent.setup();
    openApp(browser(origin));

    const find = await screen.findByRole("form", { name: /find your party/i });
    await user.type(within(find).getByLabelText(/party keyword/i), "Saklan");
    await user.click(within(find).getByRole("button", { name: /go/i }));

    expect(await screen.findByText(/acme holiday party/i)).toBeInTheDocument();
  });

  it("says so when no party is using the keyword typed, a wrong capital included", async () => {
    const { origin, signedIn } = await startServer();
    const host = await signedIn("host@example.com");
    await host.setKeyword(await host.createGame({ name: "Acme Holiday Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } }), "Saklan");
    const user = userEvent.setup();
    openApp(browser(origin));

    const find = await screen.findByRole("form", { name: /find your party/i });
    await user.type(within(find).getByLabelText(/party keyword/i), "saklan");
    await user.click(within(find).getByRole("button", { name: /go/i }));

    expect(await within(find).findByRole("status")).toHaveTextContent(/no party is using that keyword/i);
  });

  it("tells a guest their part, signed out, on the front page and on /join", async () => {
    const { origin } = await startServer();
    for (const path of ["/", "/join"]) {
      openApp(browser(origin), path);
      const guest = await screen.findByRole("region", { name: /invited to a swap/i });
      expect(guest).toHaveTextContent(/nothing to do before the party.*bring one wrapped gift.*scan the qr code.*phones are optional.*play, or just watch/i);
      expect(within(guest).getByRole("link", { name: /see a swap from a guest's side/i })).toHaveAttribute("href", "/guided/guest-quick?autoplay");
      cleanup();
    }
  });

  it("says why a pasted address won't open a Game, the homepage's own above all", async () => {
    const { origin } = await startServer();
    const user = userEvent.setup();
    openApp(browser(origin), "/join");
    const join = await screen.findByRole("form", { name: /open a game/i });
    const field = within(join).getByLabelText(/game link/i);

    await user.type(field, "https://elephantexchange.app/");
    expect(within(join).getByRole("status")).toHaveTextContent(/that's the elephant exchange homepage/i);
    expect(within(join).getByRole("button", { name: /open/i })).toBeDisabled();

    await user.clear(field);
    await user.type(field, "see you there!");
    expect(within(join).getByRole("status")).toHaveTextContent(/doesn't look like a party keyword or a game link/i);

    await user.clear(field);
    await user.type(field, "example.com/party");
    expect(within(join).getByRole("status")).toHaveTextContent(/doesn't look like a game link/i);

    await user.clear(field);
    expect(within(join).queryByRole("status")).not.toBeInTheDocument();
  });

  it("links a signed-in Host to the Guide too", async () => {
    const { signedIn } = await startServer();
    openApp(await signedIn("host@example.com"));
    await screen.findByRole("button", { name: /show my email/i });
    expect(screen.getByRole("link", { name: /host's guide/i })).toHaveAttribute("href", "/guide");
  });
});

describe("The Host's Guide", () => {
  it("covers setting up, the room, running the Game and the vote, for anyone, signed in or not", async () => {
    const { origin } = await startServer();
    openApp(browser(origin), "/guide");

    expect(await screen.findByRole("heading", { level: 2, name: /host's guide/i })).toBeInTheDocument();
    for (const section of [/before the party/i, /the room/i, /running the game/i, /worst gift vote/i]) {
      expect(screen.getByRole("heading", { level: 3, name: section })).toBeInTheDocument();
    }
    expect(screen.getByRole("main")).toHaveTextContent(/no take-backs/i);
    expect(screen.getByRole("main")).toHaveTextContent(/ready-made looks/i);
    // Remote guests: follow along by the link; to play, someone in the room opens or steals for them. Nothing remote to build.
    expect(screen.getByRole("main")).toHaveTextContent(/someone joining from home\?.*follow along.*someone in the room to play for them.*"\(from home\)"/i);
    expect(screen.getByRole("link", { name: /start a game/i })).toHaveAttribute("href", "/");
  });
});

describe("The tip jar", () => {
  const tipLink = () => within(screen.getByRole("region", { name: /a note from jim/i })).getByRole("link", { name: /leave a tip/i });

  it("asks, with no strings and no email-plan talk, on the About page, the Guide and the Host's home, linking to Ko-fi in a new tab", async () => {
    const { origin, signedIn } = await startServer();
    openApp(browser(origin), "/about");
    await screen.findByRole("heading", { name: /about elephant exchange/i });
    expect(screen.getByRole("region", { name: /a note from jim/i })).toHaveTextContent(/a small tip helps cover the cost.*no strings/i);
    expect(screen.getByRole("main")).not.toHaveTextContent(/email plan|sign-in emails a day/i);
    expect(screen.getByRole("main")).toHaveTextContent(/running it for work\? make a practice game the day before/i);
    expect(tipLink()).toHaveAttribute("href", "https://ko-fi.com/jimwilley");
    expect(tipLink()).toHaveAttribute("target", "_blank");
    expect(tipLink()).toHaveAttribute("rel", expect.stringContaining("noopener"));
    cleanup();

    openApp(browser(origin), "/guide");
    await screen.findByRole("heading", { name: /host's guide/i });
    expect(tipLink()).toHaveAttribute("href", "https://ko-fi.com/jimwilley");
    cleanup();

    // On the Host's home, just the link, at the foot by itself.
    openApp(await signedIn("host@example.com"));
    await screen.findByRole("button", { name: /new game/i });
    expect(screen.queryByRole("region", { name: /a note from jim/i })).not.toBeInTheDocument();
    const homeTip = within(screen.getByRole("contentinfo", { name: /about you/i })).getByRole("link", { name: /leave a tip/i });
    expect(homeTip).toHaveAttribute("href", "https://ko-fi.com/jimwilley");
    expect(homeTip).toHaveAttribute("target", "_blank");
  });

  it("is never shown in a Game", async () => {
    const { signedIn } = await startServer();
    const host = await signedIn("host@example.com");
    const id = await host.createGame({ name: "Acme Holiday Party", options: { ...RECOMMENDED_OPTIONS, activeSlots: 1, maxSteals: 3 } });
    openApp(host, `/games/${id}`);
    await screen.findByText(/acme holiday party/i);

    expect(screen.queryByRole("link", { name: /leave a tip/i })).not.toBeInTheDocument();
  });
});

describe("Trying the demo from the front page", () => {
  it("needs no sign-in: a visitor picks how many guests and is in the demo Game, then home lists it and offers to host a real one", async () => {
    const { origin } = await startServer();
    const user = userEvent.setup();
    const visitor = browser(origin);
    openApp(visitor, "/try");

    expect(await screen.findByText(/no sign-up/i)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /create demo game/i }));
    expect(await screen.findByRole("heading", { name: "Demo game" }, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /start game/i })).toBeInTheDocument();

    cleanup();
    openApp(visitor, "/");
    expect(await screen.findByText(/you're trying the demo/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /host your own party/i })).toBeInTheDocument(); // the sign-in form
    expect(within(await screen.findByRole("list", { name: /your games/i })).getByText("Demo game")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^new game$/i })).not.toBeInTheDocument();
  });

  it("keeps How it works and the guided tour on a visitor's home, and offers End demo, not Sign out", async () => {
    const { origin } = await startServer();
    const user = userEvent.setup();
    const visitor = browser(origin);
    openApp(visitor, "/try");
    await user.click(await screen.findByRole("button", { name: /create demo game/i }));
    await screen.findByRole("heading", { name: "Demo game" }, { timeout: 5000 });
    cleanup();

    openApp(visitor, "/");
    await screen.findByText(/you're trying the demo/i);
    const how = screen.getByRole("region", { name: /how it works/i });
    expect(within(how).getByRole("link", { name: /watch a swap play out/i })).toHaveAttribute("href", "/guided/happy-path?autoplay");
    expect(await screen.findByRole("button", { name: /^end demo$/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^sign out$/i })).not.toBeInTheDocument();
    // On the demo's home there's nowhere to go back to; on any other page, the way back sits beside End demo.
    expect(screen.queryByRole("link", { name: /back to the demo/i })).not.toBeInTheDocument();
    cleanup();

    openApp(visitor, "/about");
    expect(await screen.findByRole("link", { name: /back to the demo/i })).toHaveAttribute("href", "/");
    expect(screen.getByRole("button", { name: /^end demo$/i })).toBeInTheDocument();
  });

  it("goes straight to the demo's one question for someone signed in", async () => {
    const { signedIn } = await startServer();
    openApp(await signedIn("host@example.com"), "/try");

    expect(await screen.findByLabelText(/how many players/i)).toBeInTheDocument();
  });
});

describe("Moving between pages", () => {
  it("opens the next page at its top, not as far down as the link was", async () => {
    const { origin } = await startServer();
    const user = userEvent.setup();
    const scrolled = vi.spyOn(window, "scrollTo");
    openApp(browser(origin));
    const how = await screen.findByRole("region", { name: /how it works/i });
    scrolled.mockClear();

    await user.click(within(how).getByRole("link", { name: /host's guide/i }));

    await screen.findByRole("heading", { level: 2, name: /host's guide/i });
    expect(scrolled).toHaveBeenCalledWith(0, 0);
    scrolled.mockRestore();
  });
});

describe("The Guide's old address", () => {
  it("still opens it, for links already shared", async () => {
    const { origin } = await startServer();
    openApp(browser(origin), "/playbook");
    expect(await screen.findByRole("heading", { level: 2, name: /host's guide/i })).toBeInTheDocument();
  });
});
