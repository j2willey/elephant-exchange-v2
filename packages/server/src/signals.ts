import { randomBytes, timingSafeEqual } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { appKeys, visitorSignals, type Db } from "./db.js";

/**
 * Telling a person trying the demo from a script, a bot or our own testing, without a CAPTCHA.
 *
 * - **Ours.** Our own tests and reviewers carry a marker: the OURS_HEADER on every request (Playwright's
 *   extraHTTPHeaders), or the OURS_COOKIE, which a browser gets by opening any page once with `?ours=<key>` (the
 *   admin page shows that link). Their visits aren't counted as visitors, and their demo visitors are labelled Ours.
 * - **Automated by its own say-so.** A headless browser names itself in its user agent, and a browser driven by
 *   WebDriver (Selenium, Playwright, Puppeteer) sets navigator.webdriver, which the page reports.
 * - **Automated by how it behaves.** The page counts taps, mouse movement, keys and scrolls, and how quickly taps
 *   follow each other (never what was typed or where). A script clicks without moving the mouse, or faster than a
 *   person can read; a person moves the mouse between clicks, scrolls, and pauses.
 *
 * Only for demo visitors (the stand-in accounts, which last VISITOR_DAYS): signed-in people are known by their
 * email already, and other visitors are only ever counted, never told apart (visitors.ts).
 */

export const OURS_COOKIE = "ee_ours";
export const OURS_HEADER = "x-elephant-ours";
/** A tap this soon after the one before is a script's pace: too quick to have read anything. */
export const QUICK_TAP_MS = 250;
/** How long a new demo visitor's page has to report before "never reported" means it didn't run the page at all. */
export const REPORT_GRACE_MS = 2 * 60_000;

/** A browser that names itself as automated: headless browsers, and HTTP libraries rather than browsers. */
const AUTOMATED_AGENT = /headless|phantomjs|selenium|webdriver|puppeteer|playwright|python|curl|wget|httpclient|go-http|okhttp|java\/|node-fetch|axios|bot\b|bot\/|crawl|spider/i;

/** Why a user agent looks automated, or null. */
export function automationOf(userAgent: string): string | null {
  if (!userAgent.trim()) return "no browser name";
  const m = AUTOMATED_AGENT.exec(userAgent);
  return m ? (/headless/i.test(m[0]) ? "headless browser" : `calls itself ${m[0].replace(/\/$/, "")}`) : null;
}

export type VisitorKind = "human" | "automated" | "ours" | "unsure";

export type Signals = typeof visitorSignals.$inferSelect;

/** What the page reports, added to what it reported before. */
export interface Report {
  webdriver?: boolean | undefined;
  taps: number;
  mouseTaps: number;
  moves: number;
  keys: number;
  scrolls: number;
  quickTaps: number;
  seconds: number;
}

/**
 * Human, automated, ours, or not sure, and why in a few words. `games`: the demo Games they made. `at`: now, for
 * whether a page that never reported has had its chance.
 */
export function classify(s: Signals | undefined, games: number, at: Date): { kind: VisitorKind; why: string } {
  if (!s) return { kind: "unsure", why: "from before signals were kept" };
  if (s.ours) return { kind: "ours", why: "came with our marker" };
  if (s.automation) return { kind: "automated", why: s.automation };
  if (s.reports === 0) {
    if (games > 0 && at.getTime() - s.createdAt.getTime() > REPORT_GRACE_MS) return { kind: "automated", why: "made a demo game, but the page never reported" };
    return { kind: "unsure", why: "nothing reported yet" };
  }
  if (s.taps >= 6 && s.quickTaps * 2 >= s.taps - 1) return { kind: "automated", why: `${s.quickTaps} of ${s.taps} taps came under ${QUICK_TAP_MS / 1000} s apart` };
  if (s.mouseTaps >= 3 && s.moves < s.mouseTaps * 2) return { kind: "automated", why: `${s.mouseTaps} clicks with almost no mouse movement` };
  const actions = s.taps + s.keys + s.scrolls;
  if (actions >= 3) return { kind: "human", why: `${s.taps} taps, ${s.scrolls} scrolls over ${minutes(s.seconds)}` };
  return { kind: "unsure", why: actions === 0 ? "no taps or scrolls" : "too little to tell" };
}

const minutes = (seconds: number) => (seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`);

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** `oursKey`: from OURS_KEY; left out, one is made and kept in the database, so it lasts across restarts. */
export function createSignals(deps: { db: Db; now: () => Date; oursKey?: string | undefined }) {
  const { db, now } = deps;
  let key = deps.oursKey?.trim();
  if (!key) {
    key = db.select().from(appKeys).where(eq(appKeys.name, "ours")).get()?.value;
    if (!key) {
      db.insert(appKeys).values({ name: "ours", value: randomBytes(18).toString("base64url") }).onConflictDoNothing().run();
      key = db.select().from(appKeys).where(eq(appKeys.name, "ours")).get()!.value;
    }
  }
  const oursKey = key;

  /** Whether a request carries our marker (the header, or the cookie's value). */
  const isOurs = (marker: { header?: string | undefined; cookie?: string | undefined }) =>
    [marker.header, marker.cookie].some((v) => v !== undefined && same(v, oursKey));

  /** A demo visitor's stand-in account was just made (or reused) from this browser. */
  function started(email: string, { ours, userAgent }: { ours: boolean; userAgent: string }) {
    const at = now();
    db.insert(visitorSignals)
      .values({ email, ours, automation: automationOf(userAgent), createdAt: at, updatedAt: at })
      .onConflictDoNothing()
      .run();
    if (ours) markOurs(email);
  }

  /** A request from this demo visitor carried our marker. */
  function markOurs(email: string) {
    db.update(visitorSignals).set({ ours: true }).where(eq(visitorSignals.email, email)).run();
  }

  /** The page's latest counts, since its last report. */
  function report(email: string, r: Report, { ours, userAgent }: { ours: boolean; userAgent: string }) {
    const at = now();
    const automation = r.webdriver ? "browser driven by WebDriver" : automationOf(userAgent);
    db.insert(visitorSignals)
      .values({ email, ours, automation, ...counts(r), reports: 1, createdAt: at, updatedAt: at })
      .onConflictDoUpdate({
        target: visitorSignals.email,
        set: {
          ours: sql`${visitorSignals.ours} or ${ours ? 1 : 0}`,
          automation: sql`coalesce(${visitorSignals.automation}, ${automation})`,
          taps: sql`${visitorSignals.taps} + ${r.taps}`,
          mouseTaps: sql`${visitorSignals.mouseTaps} + ${r.mouseTaps}`,
          moves: sql`${visitorSignals.moves} + ${r.moves}`,
          keys: sql`${visitorSignals.keys} + ${r.keys}`,
          scrolls: sql`${visitorSignals.scrolls} + ${r.scrolls}`,
          quickTaps: sql`${visitorSignals.quickTaps} + ${r.quickTaps}`,
          seconds: sql`${visitorSignals.seconds} + ${r.seconds}`,
          reports: sql`${visitorSignals.reports} + 1`,
          updatedAt: at,
        },
      })
      .run();
  }

  const counts = (r: Report) => ({
    taps: r.taps,
    mouseTaps: r.mouseTaps,
    moves: r.moves,
    keys: r.keys,
    scrolls: r.scrolls,
    quickTaps: r.quickTaps,
    seconds: r.seconds,
  });

  /** Each of these visitors' signals, by email. */
  function of(emails: string[]): Map<string, Signals> {
    if (!emails.length) return new Map();
    return new Map(db.select().from(visitorSignals).where(inArray(visitorSignals.email, emails)).all().map((s) => [s.email, s]));
  }

  /** Forgets these visitors' signals, with their accounts. */
  function forget(emails: string[]) {
    if (emails.length) db.delete(visitorSignals).where(inArray(visitorSignals.email, emails)).run();
  }

  return { oursKey, isOurs, started, markOurs, report, of, forget };
}

export type SignalStore = ReturnType<typeof createSignals>;
