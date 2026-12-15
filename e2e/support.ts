import { execSync } from "node:child_process";
import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Sign-in links are written to the server's log until email is set up, so the tests read them from there.
 * SMOKE_LOGS is the command that prints that log; by default, the local Docker Compose app's.
 */
const logsCommand = process.env["SMOKE_LOGS"] ?? "docker compose logs app --no-log-prefix";

function linkFor(email: string): string {
  const lines = execSync(logsCommand, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n");
  const line = lines.filter((l) => l.includes(`Sign-in link for ${email}: `)).at(-1);
  if (!line) throw new Error(`no sign-in link for ${email} in the server log`);
  const url = new URL(line.split(": ").at(-1)!.trim());
  return url.pathname + url.search; // opened on this server, whatever BASE_URL the links name
}

/** Asks for a link on the page in view, then follows it from the log, as someone would from their email. */
export async function signIn(page: Page, email: string) {
  await page.getByLabel(/email/i).first().fill(email);
  await page.getByRole("button", { name: /send.*link|email me a link/i }).first().click();
  await expect(page.getByText(/check your email/i)).toBeVisible();
  await expect.poll(() => linkFor(email), { timeout: 5_000 }).toContain("token=");
  // The page signs in as it loads: wait for that before going anywhere else (Safari can be slower to finish).
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/auth/verify")),
    page.goto(linkFor(email)),
  ]);
}

/**
 * Back from the emailed link on a Game's welcome screen: say they're playing (ticking that they brought a gift, as
 * a person must) or watching.
 */
export async function playOrWatch(page: Page, playing: boolean) {
  const form = page.getByRole("form", { name: /playing or watching/i });
  if (playing) {
    await form.getByRole("radio", { name: /playing/i }).check();
    await form.getByRole("checkbox", { name: /wrapped gift/i }).check();
    await form.getByRole("button", { name: /join as a player|ask the host to add me/i }).click();
  } else {
    await form.getByRole("radio", { name: /watching/i }).check();
    await form.getByRole("button", { name: /join as a guest/i }).click();
  }
}

/** Fresh addresses every run (and per browser), so repeated runs never meet the per-address limit on links. */
export const runId = (browserName: string) => `${Date.now().toString(36)}${browserName.slice(0, 2)}`;

/**
 * What a locator shows right now, without waiting: the first match's attribute (or text, for `innerText`), or ""
 * when nothing matches. Unlike `getAttribute` after a `count()`, it can't hang when the element goes away in
 * between, as the last Turn does when the Final Round panel takes its place: `getAttribute` would wait for it forever.
 */
export const shownNow = (locator: Locator, what: string) =>
  locator.evaluateAll((els, what) => (els[0] ? (what === "innerText" ? (els[0] as HTMLElement).innerText : (els[0].getAttribute(what) ?? "")) : ""), what);

/**
 * A Player's phone nudges them to Pitch a Gift they just opened ("Not the gift you were hoping for?"). For a phone
 * that isn't testing that, it's closed with Not now whenever it shows up, so it never gets in the way.
 */
export async function skipPitchNudge(page: Page) {
  const nudge = page.getByRole("dialog", { name: /pitch your gift/i });
  await page.addLocatorHandler(nudge, () => nudge.getByRole("button", { name: /not now/i }).click());
}
