import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";
import { automationOf, classify, OURS_HEADER, type Signals } from "../src/signals.js";
import { capturingMailer, post, signIn } from "./support.js";

const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const LAPTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const HEADLESS = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/140.0 Safari/537.36";
const KEY = "our-own-marker-key";
const MIN = 60_000;

const quiet = { taps: 0, mouseTaps: 0, moves: 0, keys: 0, scrolls: 0, quickTaps: 0, seconds: 0 };

/** A server with an admin, our marker, a movable clock and the app's page. */
async function setup() {
  let at = Date.UTC(2026, 11, 5, 18);
  const webRoot = mkdtempSync(join(tmpdir(), "signals-web-"));
  writeFileSync(join(webRoot, "index.html"), "<!doctype html><title>Elephant Exchange</title>");
  const { sent, mailer } = capturingMailer();
  const server = createServer({ dbPath: ":memory:", mailer, webRoot, now: () => new Date(at), adminEmails: ["jim@example.org"], oursKey: KEY });
  const { app } = server;
  const jim = await signIn(app, sent, "jim@example.org");
  /** A browser starting the demo: its session cookie. */
  const visitor = async (headers: Record<string, string> = {}) => {
    const res = await app.request("/api/demo/visitor", { method: "POST", headers: { "user-agent": PHONE, ...headers } });
    return res.headers.get("set-cookie")!.match(/^session=[^;]+/)![0];
  };
  const demoGame = (cookie: string, headers: Record<string, string> = {}) =>
    app.request("/api/games", { ...post({ name: "Holiday Swap", demo: true, demoStart: "guided", settings: { activeSlots: 1, maxSteals: 3 } }, cookie), headers: { "content-type": "application/json", cookie, "user-agent": PHONE, ...headers } });
  const report = (cookie: string, body: object, headers: Record<string, string> = {}) =>
    app.request("/api/stats/signals", { method: "POST", headers: { "content-type": "application/json", cookie, "user-agent": PHONE, ...headers }, body: JSON.stringify({ ...quiet, ...body }) });
  const admin = async <T,>(path: string) => (await (await app.request(path, { headers: { cookie: jim } })).json()) as T;
  type Visitors = { visitors: { email: string; kind: string; why: string; games: number; taps: number }[]; oursLink: string; oursHeader: string; oursKey: string };
  const kinds = async () => (await admin<Visitors>("/api/admin/visitors")).visitors.map((v) => v.kind);
  const later = (ms: number) => (at += ms);
  return { app, jim, visitor, demoGame, report, admin, kinds, later, sweep: server.sweep };
}

describe("Telling people from bots and our own testing", () => {
  it("names browsers that say they're automated", () => {
    expect(automationOf(HEADLESS)).toBe("headless browser");
    expect(automationOf("python-requests/2.32")).toMatch(/python/);
    expect(automationOf("")).toBe("no browser name");
    expect(automationOf(PHONE)).toBeNull();
    expect(automationOf(LAPTOP)).toBeNull();
  });

  it("reads a person from taps, scrolls and pauses, and a script from its pace or a mouse that never moves", () => {
    const at = new Date(Date.UTC(2026, 11, 5));
    const base: Signals = { email: "v", ours: false, automation: null, ...quiet, reports: 1, createdAt: at, updatedAt: at };
    expect(classify({ ...base, taps: 9, scrolls: 4, seconds: 140 }, 1, at).kind).toBe("human");
    expect(classify({ ...base, taps: 10, quickTaps: 7 }, 1, at)).toMatchObject({ kind: "automated", why: expect.stringMatching(/7 of 10 taps/) });
    expect(classify({ ...base, taps: 5, mouseTaps: 5, moves: 4 }, 1, at)).toMatchObject({ kind: "automated", why: expect.stringMatching(/no mouse movement/) });
    expect(classify({ ...base, taps: 5, mouseTaps: 5, moves: 80, seconds: 60 }, 1, at).kind).toBe("human");
    expect(classify({ ...base, taps: 1 }, 1, at).kind).toBe("unsure");
    expect(classify({ ...base, ours: true, taps: 20, quickTaps: 19 }, 1, at).kind).toBe("ours");
    expect(classify(undefined, 3, at)).toMatchObject({ kind: "unsure", why: expect.stringMatching(/before/) });
    // A page that made a Game but never reported didn't run the app at all, once it's had its chance.
    expect(classify({ ...base, reports: 0 }, 1, at).kind).toBe("unsure");
    expect(classify({ ...base, reports: 0 }, 1, new Date(at.getTime() + 5 * MIN)).kind).toBe("automated");
  });

  it("labels each demo visitor on the admin page, counting each once however many demo Games they make", async () => {
    const { visitor, demoGame, report, admin, kinds, later } = await setup();
    const person = await visitor();
    await demoGame(person);
    await demoGame(person);
    await report(person, { taps: 6, scrolls: 3, seconds: 95 });
    await report(person, { taps: 4, keys: 2, seconds: 40 });

    const script = await visitor({ "user-agent": LAPTOP });
    await demoGame(script, { "user-agent": LAPTOP });
    await report(script, { webdriver: true, taps: 12, quickTaps: 2 }, { "user-agent": LAPTOP });

    const headless = await visitor({ "user-agent": HEADLESS });
    await demoGame(headless, { "user-agent": HEADLESS });

    const ours = await visitor({ [OURS_HEADER]: KEY });
    await demoGame(ours);

    const curl = await visitor({ "user-agent": LAPTOP });
    await demoGame(curl, { "user-agent": LAPTOP }); // and never runs the page
    later(5 * MIN);

    const listed = await admin<{ visitors: { kind: string; games: number; taps: number; why: string }[] }>("/api/admin/visitors");
    expect(listed.visitors).toHaveLength(5);
    expect(await kinds()).toEqual(["automated", "ours", "automated", "automated", "human"]); // newest first
    expect(listed.visitors.at(-1)).toMatchObject({ kind: "human", games: 2, taps: 10 });
    expect(listed.visitors.map((v) => v.why)).toEqual([
      expect.stringMatching(/never reported/),
      "came with our marker",
      "headless browser",
      "browser driven by WebDriver",
      expect.stringMatching(/10 taps/),
    ]);

    const games = await admin<{ host: string; who: string }[]>("/api/admin/games");
    expect(games.map((g) => g.who)).toEqual(["automated", "ours", "automated", "automated", "human", "human"]);
  });

  it("marks a visitor as ours if any of their requests carries the marker, however they started", async () => {
    const { visitor, demoGame, report, kinds } = await setup();
    const reviewer = await visitor();
    await report(reviewer, { taps: 9, scrolls: 3, seconds: 200 });
    expect(await kinds()).toEqual(["human"]);
    await demoGame(reviewer, { [OURS_HEADER]: KEY });
    expect(await kinds()).toEqual(["ours"]);
    // A wrong key is nobody's marker.
    const other = await visitor({ [OURS_HEADER]: "guess" });
    await report(other, { taps: 9, scrolls: 3, seconds: 200 });
    expect(await kinds()).toEqual(["human", "ours"]);
  });

  it("gives a browser our marker from the admin page's link, and leaves its visits and demos out of the counts", async () => {
    const { app, jim, visitor, demoGame, admin } = await setup();
    const { oursLink, oursHeader } = await admin<{ oursLink: string; oursHeader: string }>("/api/admin/visitors");
    expect(oursHeader).toBe(OURS_HEADER);
    const link = new URL(oursLink);
    expect(link.searchParams.get("ours")).toBe(KEY);

    const opened = await app.request(`/${link.search}`, { headers: { "user-agent": LAPTOP } });
    const marker = opened.headers.get("set-cookie")!.match(/^ee_ours=[^;]+/)![0];
    expect(opened.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    await app.request("/try", { headers: { "user-agent": LAPTOP, cookie: marker } });
    const ours = await visitor({ "user-agent": LAPTOP, cookie: marker });
    await demoGame(`${ours}; ${marker}`, { "user-agent": LAPTOP });
    // A wrong key sets nothing.
    expect((await app.request("/?ours=guess", { headers: { "user-agent": PHONE } })).headers.get("set-cookie")).toBeNull();
    // ?ours=off takes the marker away.
    expect((await app.request("/?ours=off", { headers: { "user-agent": LAPTOP, cookie: marker } })).headers.get("set-cookie")).toMatch(/ee_ours=;/);

    const stats = (await (await app.request("/api/admin/stats", { headers: { cookie: jim } })).json()) as {
      visitors: { visitors: number; ours: number }[];
      insights: { demoVisitors: { count: number }[]; demosStarted: unknown[] };
    };
    // Our link and /try are ours; the ?ours=guess load is a visitor, and so is the ?ours=off one, unmarked by then.
    expect(stats.visitors.at(-1)).toMatchObject({ visitors: 2, ours: 2 });
    expect(stats.insights.demoVisitors).toEqual([]);
    expect(stats.insights.demosStarted).toEqual([]);
    expect(await admin<{ visitors: { kind: string }[] }>("/api/admin/visitors")).toMatchObject({ visitors: [{ kind: "ours" }] });
  });

  it("keeps nothing from anyone but a demo visitor, and forgets a visitor's signals with their account", async () => {
    const { visitor, report, kinds, later, sweep } = await setup();
    expect((await report("", { taps: 4 })).status).toBe(204);
    const v = await visitor();
    await report(v, { taps: 4 });
    expect(await kinds()).toEqual(["human"]);
    later(8 * 24 * 60 * MIN);
    expect(sweep().visitors).toBe(1);
    expect(await kinds()).toEqual([]);
  });
});
