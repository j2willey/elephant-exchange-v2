import { expect, test, type Locator, type Page, type WebSocketRoute } from "@playwright/test";
import { runId, signIn } from "./support";

/**
 * A whole party on one machine, the way Jim can't test it with one phone and one laptop: the Host and a Co-host
 * take turns entering picks from their own phones, three guests follow on theirs (two more Players were typed in by
 * the Host), and the big screen keeps score. Along the way one guest's phone drops off the Wi-Fi and has to catch up.
 *
 * The Draw is random, so the test doesn't know who'll be up: it reads each Turn off the console and plays it by a
 * fixed plan: steal the first Gift until it's Frozen (never a take-back), otherwise open the next one.
 */

const GIFTS = ["Socks", "Mug", "Candle", "Leg lamp", "Puzzle", "Fruitcake", "Snow globe"];
const STEALS_TO_FREEZE = 2;

test.use({ actionTimeout: 15_000 });

test("a whole party: Host and Co-host share the console, guests follow on their phones, one drops offline and catches up", async ({
  browser,
  browserName,
}) => {
  test.setTimeout(240_000);
  const run = runId(browserName);
  const phone = async () => (await browser.newContext()).newPage();

  /**
   * A phone whose connection the test can cut and restore, like walking out of Wi-Fi range. Offline, every request
   * fails and its live connection is dropped and refused until it's back. (The browsers' own offline mode differs:
   * Safari's leaves an open live connection running, so the test cuts each part itself.)
   */
  async function droppablePhone() {
    const context = await browser.newContext();
    let offline = false;
    const open = new Set<WebSocketRoute>();
    await context.route("**/*", (route) => (offline ? route.abort("internetdisconnected") : route.fallback()));
    await context.routeWebSocket(/\/socket\.io\//, (ws) => {
      if (offline) return void ws.close();
      ws.connectToServer();
      open.add(ws);
      ws.onClose(() => open.delete(ws));
    });
    const setOnline = async (online: boolean) => {
      offline = !online;
      if (!online) for (const ws of open) await ws.close();
    };
    return { page: await context.newPage(), setOnline };
  }

  // ---- Before the party: the Host sets it up, with a Co-host and two Players who have no phone ------------------
  const host = await phone();
  await host.goto("/login");
  await signIn(host, `host-${run}@example.com`);
  await host.getByRole("button", { name: /new game/i }).click();
  const note = host.getByRole("dialog", { name: /a note from jim/i });
  if (await note.isVisible()) await note.getByRole("button", { name: /continue/i }).click();
  await host.getByLabel(/name of the game/i).fill(`Party ${run}`);
  await host.getByRole("button", { name: /customize settings/i }).click();
  await host.getByLabel(/steals before a gift is frozen/i).fill(String(STEALS_TO_FREEZE));
  await host.getByRole("radio", { name: /players sign up on their phones/i }).check();
  await host.getByRole("button", { name: /create the game/i }).click();
  await expect(host.getByRole("heading", { name: `Party ${run}` })).toBeVisible();
  const gameUrl = host.url();
  for (const name of ["Eve", "Fay"]) {
    await host.getByLabel(/player's name/i).fill(name);
    await host.getByRole("button", { name: /add player/i }).click();
    await expect(host.getByText(name, { exact: true })).toBeVisible();
  }

  // A Co-host, added by email before they've ever opened the Game.
  await host.goto(`${gameUrl}/cohosts`);
  await host.getByLabel(/add a co-host by email/i).fill(`dee-${run}@example.com`);
  await Promise.all([
    host.waitForResponse((r) => r.request().method() === "POST" && /\/cohosts$/.test(r.url()) && r.ok()),
    host.getByRole("button", { name: /^add$/i }).click(),
  ]);
  await host.goto(gameUrl);

  const dee = await phone();
  await dee.goto("/login");
  await signIn(dee, `dee-${run}@example.com`);
  await dee.goto(gameUrl);
  await expect(dee.getByRole("button", { name: /start game/i })).toBeVisible(); // the console, not the guest view

  // ---- Guests arrive and sign themselves up -----------------------------------------------------------------------
  const guests: Record<string, Page> = {};
  let setBobOnline: (online: boolean) => Promise<void> = async () => {};
  for (const name of ["Ann", "Bob", "Cat"]) {
    const { page, setOnline } = await droppablePhone();
    if (name === "Bob") setBobOnline = setOnline;
    await page.goto(gameUrl);
    const join = page.getByRole("form", { name: /join this game/i });
    await join.getByLabel(/your name/i).fill(name);
    await join.getByRole("checkbox", { name: /i brought a gift/i }).check();
    await signIn(page, `${name.toLowerCase()}-${run}@example.com`);
    await expect(page).toHaveURL(gameUrl);
    await page.getByRole("tab", { name: /^you$/i }).click();
    await expect(page.getByText(new RegExp(`you're playing as ${name}`, "i"))).toBeVisible();
    guests[name] = page;
  }
  const players = ["Ann", "Bob", "Cat", "Eve", "Fay"];
  for (const console of [host, dee]) {
    for (const name of players) await expect(console.getByRole("list", { name: "Players" }).getByText(name, { exact: true })).toBeVisible();
  }

  const screen = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, isMobile: false, hasTouch: false })).newPage();
  await screen.goto(`${gameUrl}/screen`);
  await expect(screen.getByRole("img", { name: /qr code/i })).toBeVisible();

  // ---- The swap: the Co-host starts it, then the two consoles take turns entering picks ---------------------------
  await dee.getByRole("button", { name: /start game/i }).click();
  for (const page of Object.values(guests)) await page.getByRole("tab", { name: /gifts/i }).click();
  const board = screen.getByRole("list", { name: "Gifts" });

  const consoles = [host, dee];
  const turnOn = (console: Page) => console.getByRole("region", { name: /'s turn$/ });
  const nameOf = async (turn: Locator) => (await turn.getAttribute("aria-label"))!.replace(/'s turn$/, "");
  /** What a console shows of the play: changes with every pick, so a console showing a new one has caught up. */
  const shown = async (console: Page, turn: Locator) => {
    const gifts = console.getByRole("list", { name: "Gifts" });
    return `${(await turn.count()) ? await turn.getAttribute("aria-label") : ""}|${(await gifts.count()) ? await gifts.innerText() : ""}`;
  };
  const opened: string[] = [];
  let target = { steals: 0, lastLoser: "" }; // the first Gift opened, stolen until Frozen
  let previous = "";
  let bobOffline = false;

  for (let pick = 0; pick < 30; pick++) {
    const console = consoles[pick % 2]!;
    const finalPanel = console.getByRole("region", { name: "Final Round" });
    const turn = turnOn(console);
      await expect(turn.or(finalPanel).first()).toBeVisible();
    await expect.poll(async () => ((await finalPanel.isVisible()) ? "final" : await shown(console, turn))).not.toBe(previous);
    if (await finalPanel.isVisible()) break;
    const up = await nameOf(turn);
    previous = await shown(console, turn);

    // Whoever is up sees it's them on their own phone.
    const theirs = guests[up];
    if (theirs && !(up === "Bob" && bobOffline)) await expect(theirs.getByRole("status", { name: "Who's up" })).toHaveClass(/mine/);

    const first = opened[0];
    const steal = first ? turn.getByRole("button", { name: new RegExp(`^steal ${first} from`, "i") }) : undefined;
    if (steal && target.steals < STEALS_TO_FREEZE && up !== target.lastLoser && (await steal.isVisible())) {
      const loser = (await steal.textContent())!.replace(/^.* from /, "");
      await steal.click();
      target = { steals: target.steals + 1, lastLoser: loser };
      await expect(board.getByRole("listitem", { name: first! })).toContainText(up);
    } else {
      const gift = GIFTS[opened.length]!;
      await turn.getByPlaceholder(/what's in/i).fill(gift);
      await turn.getByRole("button", { name: /open gift/i }).click();
      opened.push(gift);
      await expect(board.getByRole("listitem", { name: gift })).toContainText(up);
    }

    // After the first Gift is opened, Bob's phone loses its connection for a Steal and a Chat post…
    if (opened.length === 1 && target.steals === 0 && !bobOffline) {
      await setBobOnline(false);
      bobOffline = true;
    }
    // …and comes back once the Gift has been stolen: it must catch up on the Gift and on the Chat it missed.
    if (bobOffline && target.steals === 1) {
      const ann = guests["Ann"]!;
      await ann.getByRole("tab", { name: /^post/i }).click();
      await ann.getByLabel(/what's happening/i).fill(`Who's got the ${first} now?`);
      await ann.getByRole("button", { name: /^post$/i }).click();
      await expect(host.getByRole("feed").getByText(`Who's got the ${first} now?`)).toBeVisible();
      await ann.getByRole("tab", { name: /gifts/i }).click();

      const bob = guests["Bob"]!;
      const bobsGift = bob.getByRole("list", { name: "Gifts" }).getByRole("listitem", { name: first! });
      const stolenBy = (await board.getByRole("listitem", { name: first! }).locator(".board-holder").textContent())!;
      await bob.waitForTimeout(1_000); // time enough for an update to arrive, had the phone been online
      await expect(bobsGift).not.toContainText(stolenBy); // offline: it really missed the Steal
      await setBobOnline(true);
      bobOffline = false;
      await expect(bobsGift).toContainText(stolenBy, { timeout: 15_000 });
      await bob.getByRole("tab", { name: /chat/i }).click();
      await expect(bob.getByRole("feed").getByText(`Who's got the ${first} now?`)).toBeVisible({ timeout: 15_000 });
      await bob.getByRole("tab", { name: /gifts/i }).click();
    }
  }

  // The first Gift was Frozen on its last Steal: the big screen says so, and nobody is offered it any more.
  expect(target.steals).toBe(STEALS_TO_FREEZE);
  await expect(board.getByRole("listitem", { name: opened[0]! })).toHaveClass(/frozen/);
  expect(opened).toHaveLength(players.length);

  // ---- The Final Round: two Players get a last chance. The first steals; the one they took from takes theirs ------
  const final = host.getByRole("region", { name: "Final Round" });
  await final.getByLabel(/how many players get a final chance/i).fill("2");
  await final.getByLabel(/how many unopened gifts/i).fill("0");
  await final.getByRole("button", { name: /start the final round/i }).click();
  await expect(screen.getByText(/final round/i).first()).toBeVisible();

  // The same Player can be up twice running here (a Victim may steal their Gift back), so the Host enters these
  // picks alone and waits for each to be applied before reading the next.
  for (let pick = 0; pick < 10; pick++) {
    const turn = host.getByRole("region", { name: /'s final turn$/ });
    if ((await turn.count()) === 0) break;
    const take = turn.getByRole("button", { name: /^take /i }).first();
    const steal = turn.getByRole("button", { name: /^steal /i }).first();
    const button = (await take.isVisible()) ? take : pick === 0 && (await steal.isVisible()) ? steal : turn.getByRole("button", { name: /^keep /i });
    const before = await shown(host, turn);
    await Promise.all([host.waitForResponse((r) => r.request().method() === "POST" && /\/commands$/.test(r.url())), button.click()]);
    await expect.poll(() => shown(host, turn)).not.toBe(before);
  }

  // ---- The end: everyone's screen agrees on who went home with what -----------------------------------------------
  await host.getByRole("link", { name: /settings/i }).click();
  await host.getByRole("button", { name: /end the game/i }).click();
  await host.getByRole("button", { name: /yes, end it now/i }).click();
  await host.goto(gameUrl);
  for (const page of Object.values(guests)) await expect(page.getByRole("status", { name: "Who's up" })).toContainText(/game over/i);

  const outcome = new Map<string, string>();
  for (const row of await board.getByRole("listitem").all()) {
    outcome.set((await row.getAttribute("aria-label"))!, (await row.locator(".board-holder").textContent())!.trim());
  }
  expect([...outcome.keys()].sort()).toEqual([...opened].sort());
  expect([...outcome.values()].sort()).toEqual([...players].sort()); // one Gift each, nobody left out
  for (const page of [host, dee, ...Object.values(guests)]) {
    const gifts = page.getByRole("list", { name: "Gifts" });
    for (const [gift, holder] of outcome) await expect(gifts.getByRole("listitem", { name: gift })).toContainText(`— ${holder}`);
  }
});
