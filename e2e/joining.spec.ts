import { execSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { playOrWatch, runId, shownNow, signIn } from "./support";

/**
 * Every way into a Game, each from its own phone: the paths a Host can't try alone. Two Games: one where the Host
 * enters the Players (guest-list emails, an emailed invitation, a guest asking to play), and one made for later
 * (sign-up ahead, check-in on the day, someone who forgot their gift, a late arrival after the start).
 */

test.use({ actionTimeout: 15_000 });

const logsCommand = process.env["SMOKE_LOGS"] ?? "docker compose logs app --no-log-prefix";

/** The invitation emailed to `email`, read from the server's log as the sign-in links are. */
function invitationFor(email: string): string | undefined {
  const line = execSync(logsCommand, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\n")
    .filter((l) => l.startsWith(`Invitation for ${email} to `))
    .at(-1);
  if (!line) return undefined;
  const url = new URL(line.split(": ").at(-1)!.trim());
  return url.pathname + url.search;
}

/** A Host, signed in, with a new Game made from the full list of options. */
async function newGame(host: Page, name: string, { later, selfSignUp }: { later: boolean; selfSignUp: boolean }) {
  await host.goto("/login");
  await signIn(host, `host-${name.toLowerCase().replace(/\W+/g, "-")}@example.com`);
  await host.getByRole("button", { name: /new game/i }).click();
  await host.getByLabel(/name of the game/i).fill(name);
  if (later) await host.getByRole("radio", { name: /later: i'll send the link ahead/i }).check();
  await host.getByRole("button", { name: /customize settings/i }).click();
  await host.getByRole("radio", { name: selfSignUp ? /players sign up on their phones/i : /i'll enter them/i }).check();
  await host.getByRole("button", { name: /create the game/i }).click();
  await expect(host.getByRole("heading", { name })).toBeVisible();
  return host.url();
}

async function addPlayer(host: Page, name: string) {
  await host.getByLabel(/player's name/i).fill(name);
  await host.getByRole("button", { name: /add player/i }).click();
  await expect(host.getByRole("list", { name: "Players" }).getByText(name, { exact: true })).toBeVisible();
}

const roster = (host: Page) => host.getByRole("list", { name: "Players" });

async function playingAs(page: Page, name: string) {
  await page.getByRole("tab", { name: /^players$/i }).click();
  await expect(page.getByText(new RegExp(`you're playing as ${name}`, "i"))).toBeVisible();
}

test("the Host enters the Players: one signs in with the email the Host has, one opens an emailed invitation, one asks to play", async ({
  browser,
  browserName,
}) => {
  const run = runId(browserName);
  const phone = async () => (await browser.newContext()).newPage();
  const email = (name: string) => `${name.toLowerCase()}-${run}@example.com`;

  const host = await phone();
  const gameUrl = await newGame(host, `Office ${run}`, { later: false, selfSignUp: false });
  for (const name of ["Ann", "Bob", "Cat"]) await addPlayer(host, name);
  for (const name of ["Ann", "Bob"]) {
    await roster(host).getByRole("button", { name: `Add ${name}'s email` }).click();
    const form = host.getByRole("form", { name: `${name}'s email` });
    await form.getByLabel(`${name}'s email`).fill(email(name));
    await form.getByRole("button", { name: /^save$/i }).click();
    await expect(form).toBeHidden();
  }

  // Ann signs in from the front door with the email the Host has for her: she *is* Ann, with nothing to fill in.
  const ann = await phone();
  await ann.goto("/login");
  await signIn(ann, email("Ann"));
  await ann.goto(gameUrl);
  // On the guest list, but is her gift here? She says so on her phone before she can be called.
  await ann.getByRole("region", { name: /^check in$/i }).getByRole("button", { name: /yes, i'm playing/i }).click();
  await playingAs(ann, "Ann");
  await expect(roster(host).getByRole("listitem").filter({ hasText: "Ann" })).toContainText(/✓ in/); // live

  // Bob gets an emailed invitation (Ann is in already, so it's just him), which signs him in once, as Bob.
  await host.getByRole("button", { name: /email invitations \(1 not invited yet\)/i }).click();
  await host.getByRole("button", { name: /^send$/i }).click();
  await expect(host.getByText(/sent 1 invitation\./i)).toBeVisible();
  await expect.poll(() => invitationFor(email("Bob")), { timeout: 5_000 }).toContain("/");
  const bob = await phone();
  await bob.goto(invitationFor(email("Bob"))!);
  await expect(bob).toHaveURL(gameUrl);
  await bob.getByRole("region", { name: /^check in$/i }).getByRole("button", { name: /yes, i'm playing/i }).click();
  await playingAs(bob, "Bob");
  await expect(roster(host).getByRole("listitem").filter({ hasText: "Bob" })).toContainText(/✓ in/);

  // The same link forwarded to someone else doesn't sign them in as Bob.
  const forwarded = await phone();
  await forwarded.goto(invitationFor(email("Bob"))!);
  await expect(forwarded.getByRole("heading", { name: /opened already/i })).toBeVisible();

  // Dan isn't on the list: he scans the QR code, says he brought a gift, and the Host adds him.
  const dan = await phone();
  await dan.goto(gameUrl);
  const join = dan.getByRole("form", { name: /join this game/i });
  await join.getByLabel(/your name/i).fill("Dan");
  await signIn(dan, email("Dan"));
  await expect(dan).toHaveURL(gameUrl);
  await playOrWatch(dan, true);
  const asking = host.getByRole("region", { name: /waiting room/i });
  await asking.getByRole("listitem", { name: "Dan" }).getByRole("button", { name: /^let in$/i }).click();
  await expect(roster(host).getByText("Dan", { exact: true })).toBeVisible();
  await playingAs(dan, "Dan");

  // Everyone is in and the swap starts: each phone shows the same Turn the Host's console does.
  await host.getByRole("button", { name: /start game/i }).click();
  const up = (await host.getByRole("region", { name: /'s turn$/ }).getAttribute("aria-label"))!.replace(/'s turn$/, "");
  for (const page of [ann, bob, dan]) await expect(page.getByRole("status", { name: "Who's up" })).toContainText(up);
});

test("a Game for later: sign up ahead, check in on the day, forget a gift, or arrive after the start", async ({ browser, browserName }) => {
  test.setTimeout(120_000);
  const run = runId(browserName);
  const phone = async () => (await browser.newContext()).newPage();
  const email = (name: string) => `${name.toLowerCase()}-${run}@example.com`;

  const host = await phone();
  const gameUrl = await newGame(host, `Lodge ${run}`, { later: true, selfSignUp: true });
  await addPlayer(host, "Eve"); // no phone: the Host's own typed-in Players count as here

  /** Someone opening the Game's link and signing up, with a gift or without. */
  async function arrive(name: string, gift: boolean) {
    const page = await phone();
    await page.goto(gameUrl);
    const join = page.getByRole("form", { name: /join this game/i });
    await join.getByLabel(/your name/i).fill(name);
    await signIn(page, email(name));
    await expect(page).toHaveURL(gameUrl);
    // Before the day the box says "I'm bringing a wrapped gift"; on the day, "I brought a wrapped gift".
    await playOrWatch(page, gift);
    return page;
  }

  // The week before: three sign up to play, and Dan just to watch.
  const ann = await arrive("Ann", true);
  const bob = await arrive("Bob", true);
  const cat = await arrive("Cat", true);
  const dan = await arrive("Dan", false);
  for (const name of ["Ann", "Bob", "Cat", "Eve"]) await expect(roster(host).getByText(name, { exact: true })).toBeVisible();
  await expect(roster(host).getByText("Dan", { exact: true })).toBeHidden();
  await dan.getByRole("tab", { name: /^players$/i }).click();
  await expect(dan.getByText(/you're playing as/i)).toBeHidden();

  // On the day the Host opens check-in. Ann brought hers; Bob forgot his and watches instead; Cat is running late.
  await host.getByRole("button", { name: /open check-in/i }).click();
  const checkIn = host.getByRole("region", { name: /^check-in$/i });
  await expect(checkIn).toContainText(/checked in: 1 of 4/i); // Eve
  await ann.getByRole("region", { name: /^check in$/i }).getByRole("button", { name: /yes, i'm playing/i }).click();
  await bob.getByRole("region", { name: /^check in$/i }).getByRole("button", { name: /i forgot it/i }).click();
  await expect(bob.getByText(/you're watching this one/i)).toBeVisible();
  await expect(checkIn).toContainText(/checked in: 2 of 3/i);
  await expect(roster(host).getByText("Bob", { exact: true })).toBeHidden();

  // The Host starts without Cat, after a warning.
  await host.getByRole("button", { name: /start game/i }).click();
  await host.getByRole("group", { name: /start anyway/i }).getByRole("button", { name: /start anyway/i }).click();

  // Cat arrives and checks in; Fay turns up after the start and signs up there and then. Both join the line.
  await cat.getByRole("region", { name: /^check in$/i }).getByRole("button", { name: /yes, i'm playing/i }).click();
  const fay = await arrive("Fay", true);
  await playingAs(fay, "Fay");

  // Play it out: everyone who's here is called exactly once, and nobody who isn't.
  const called = new Set<string>();
  let before = "";
  for (let pick = 0; pick < 10; pick++) {
    const turn = host.getByRole("region", { name: /'s turn$/ });
    const finalPanel = host.getByRole("region", { name: "Final Round" });
    await expect(turn.or(finalPanel).first()).toBeVisible();
    const now = async () => ((await finalPanel.isVisible()) ? "final" : await shownNow(turn, "aria-label"));
    await expect.poll(async () => [before, ""].includes(await now()), { timeout: 10_000 }).toBe(false); // the Host's console has moved on
    if (await finalPanel.isVisible()) break;
    before = (await turn.getAttribute("aria-label"))!;
    const up = before.replace(/'s turn$/, "");
    expect(called.has(up), `${up} was called twice`).toBe(false);
    called.add(up);
    await turn.getByPlaceholder(/what's in/i).fill(`${up}'s gift`);
    await turn.getByRole("button", { name: /open gift/i }).click();
  }
  expect([...called].sort()).toEqual(["Ann", "Cat", "Eve", "Fay"]);
  for (const watcher of [bob, dan]) await expect(watcher.getByRole("status", { name: "Who's up" })).toContainText(/nobody|final round/i);
});
