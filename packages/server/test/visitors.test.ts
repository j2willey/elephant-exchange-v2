import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";
import { capturingMailer, post, signIn } from "./support.js";
import { dailyCounts, openDb, refVisits, visitorDays, visitorsSeen } from "../src/db.js";
import { createVisitors } from "../src/visitors.js";

/** Visitors on a fresh database, with a clock the test moves. */
function setup() {
  const db = openDb(":memory:");
  let at = new Date("2026-11-23T15:00:00Z");
  const visitors = createVisitors({ db, now: () => at });
  const nextDay = () => (at = new Date(at.getTime() + 24 * 60 * 60_000));
  return { db, visitors, nextDay };
}

const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const LAPTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const today = (v: ReturnType<typeof setup>["visitors"]) => v.lastDays(1)[0]!;

describe("Counting visitors", () => {
  it("counts each visitor once a day, however many pages they load", () => {
    const { visitors } = setup();
    expect(visitors.arrived({ ip: "1.2.3.4", userAgent: PHONE, path: "/" })).toBe("visitor");
    expect(visitors.arrived({ ip: "1.2.3.4", userAgent: PHONE, path: "/try" })).toBe("again");
    expect(visitors.arrived({ ip: "1.2.3.4", userAgent: LAPTOP, path: "/" })).toBe("visitor"); // another device there
    expect(visitors.arrived({ ip: "5.6.7.8", userAgent: PHONE, path: "/" })).toBe("visitor");

    expect(today(visitors)).toMatchObject({ visitors: 3 });
  });

  it("says where each visitor first landed, and how many came from a ?ref= link", () => {
    const { visitors } = setup();
    visitors.arrived({ ip: "1.1.1.1", userAgent: PHONE, path: "/" });
    visitors.arrived({ ip: "2.2.2.2", userAgent: PHONE, path: "/about" });
    visitors.arrived({ ip: "3.3.3.3", userAgent: PHONE, path: "/try", ref: "linkedin" });
    visitors.arrived({ ip: "4.4.4.4", userAgent: PHONE, path: "/games/a.xyz" });
    visitors.arrived({ ip: "5.5.5.5", userAgent: PHONE, path: "/login" });
    visitors.arrived({ ip: "1.1.1.1", userAgent: PHONE, path: "/games/a.xyz", ref: "facebook" }); // a visitor already, but from a link

    expect(today(visitors)).toMatchObject({ visitors: 5, front: 2, demo: 1, game: 1, other: 1, fromLinks: 2 });
  });

  it("counts the guided tour as the demo, and a ?ref= on it as from a link and from that source", () => {
    const { db, visitors } = setup();
    visitors.arrived({ ip: "1.1.1.1", userAgent: PHONE, path: "/guided/happy-path", ref: "linkedin" });

    expect(today(visitors)).toMatchObject({ visitors: 1, demo: 1, triedDemo: 1, fromLinks: 1 });
    expect(db.select().from(refVisits).all()).toEqual([{ day: "2026-11-23", ref: "linkedin", visits: 1 }]);
  });

  it("counts a visitor who reaches the demo from the front page as trying it, once a day however often", () => {
    const { visitors, nextDay } = setup();
    visitors.arrived({ ip: "1.1.1.1", userAgent: PHONE, path: "/" });
    // Taps inside the app, which the browser reports: the server sees no page load.
    visitors.told({ ip: "1.1.1.1", userAgent: PHONE, demo: true });
    visitors.told({ ip: "1.1.1.1", userAgent: PHONE, demo: true });
    visitors.arrived({ ip: "1.1.1.1", userAgent: PHONE, path: "/try" }); // a reload
    visitors.arrived({ ip: "2.2.2.2", userAgent: PHONE, path: "/" }); // never tries it

    expect(today(visitors)).toMatchObject({ visitors: 2, front: 2, demo: 0, triedDemo: 1 });
    nextDay();
    visitors.told({ ip: "1.1.1.1", userAgent: PHONE, demo: true });
    expect(today(visitors)).toMatchObject({ triedDemo: 1 });
  });

  it("counts each source once a visitor a day, from the page load or the browser, whichever says so first", () => {
    const { db, visitors, nextDay } = setup();
    visitors.arrived({ ip: "1.1.1.1", userAgent: PHONE, path: "/try", ref: "linkedin" });
    visitors.told({ ip: "1.1.1.1", userAgent: PHONE, ref: "linkedin" }); // the same arrival, as the browser says it
    visitors.arrived({ ip: "1.1.1.1", userAgent: PHONE, path: "/", ref: "facebook" }); // later, the other post
    visitors.told({ ip: "2.2.2.2", userAgent: PHONE, ref: "linkedin" });
    visitors.told({ ip: "3.3.3.3", userAgent: "LinkedInBot/1.0 (compatible; Mozilla/5.0)", ref: "linkedin" }); // a preview

    expect(today(visitors)).toMatchObject({ fromLinks: 2 });
    const refs = () => db.select().from(refVisits).all().map((r) => [r.day, r.ref, r.visits]);
    expect(refs()).toEqual([
      ["2026-11-23", "linkedin", 2],
      ["2026-11-23", "facebook", 1],
    ]);
    nextDay(); // a new day: counted again
    visitors.told({ ip: "1.1.1.1", userAgent: PHONE, ref: "linkedin" });
    expect(refs()).toContainEqual(["2026-11-24", "linkedin", 1]);
  });

  it("counts link previews and crawlers apart from visitors", () => {
    const { visitors } = setup();
    for (const bot of [
      "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)",
      "",
    ])
      expect(visitors.arrived({ ip: "9.9.9.9", userAgent: bot, path: "/" })).toBe("preview");

    expect(today(visitors)).toMatchObject({ visitors: 0, previews: 6 });
  });

  it("counts someone tapping the link inside the LinkedIn or Facebook app as a visitor", () => {
    const { visitors } = setup();
    const inLinkedIn = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.31.6";
    const inFacebook = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0]";
    expect(visitors.arrived({ ip: "1.1.1.1", userAgent: inLinkedIn, path: "/try", ref: "linkedin" })).toBe("visitor");
    expect(visitors.arrived({ ip: "2.2.2.2", userAgent: inFacebook, path: "/try", ref: "facebook" })).toBe("visitor");
    expect(visitors.arrived({ ip: "3.3.3.3", userAgent: "WhatsApp/2.24.1 A", path: "/" })).toBe("preview");
  });

  it("can't link a visitor across days: a new secret each day, and yesterday's fingerprints and secret are deleted", () => {
    const { db, visitors, nextDay } = setup();
    visitors.arrived({ ip: "1.2.3.4", userAgent: PHONE, path: "/" });
    const [first] = db.select().from(visitorsSeen).all();
    expect(first!.fingerprint).not.toContain("1.2.3.4");

    nextDay();
    expect(visitors.arrived({ ip: "1.2.3.4", userAgent: PHONE, path: "/" })).toBe("visitor"); // counted again
    const [second] = db.select().from(visitorsSeen).all().filter((r) => r.day !== first!.day);
    expect(second!.fingerprint).not.toBe(first!.fingerprint);

    expect(visitors.sweep()).toBe(1);
    expect(db.select().from(visitorsSeen).all().map((r) => r.day)).toEqual([second!.day]);
    expect(db.select().from(visitorDays).all().map((r) => r.day)).toEqual([second!.day]);
    // The day's totals stay.
    expect(db.select().from(dailyCounts).all().filter((r) => r.name === "visitors").map((r) => r.count)).toEqual([1, 1]);
  });

  it("keeps the day's secret across a restart, so nobody is counted twice", () => {
    const { db, visitors } = setup();
    visitors.arrived({ ip: "1.2.3.4", userAgent: PHONE, path: "/" });
    const restarted = createVisitors({ db, now: () => new Date("2026-11-23T20:00:00Z") });
    expect(restarted.arrived({ ip: "1.2.3.4", userAgent: PHONE, path: "/" })).toBe("again");
  });

  it("counts the guided tour and a demo Game apart from opening the demo page, each once a visitor a day", () => {
    const { visitors } = setup();
    visitors.arrived({ ip: "1.1.1.1", userAgent: PHONE, path: "/try" }); // looks, and leaves
    visitors.arrived({ ip: "2.2.2.2", userAgent: PHONE, path: "/try" });
    visitors.told({ ip: "2.2.2.2", userAgent: PHONE, started: "guided" });
    visitors.told({ ip: "2.2.2.2", userAgent: PHONE, started: "guided" }); // watches it again
    visitors.arrived({ ip: "3.3.3.3", userAgent: PHONE, path: "/try" });
    visitors.told({ ip: "3.3.3.3", userAgent: PHONE, started: "self" });
    visitors.told({ ip: "4.4.4.4", userAgent: "LinkedInBot/1.0 (compatible; Mozilla/5.0)", started: "self" });

    expect(today(visitors)).toMatchObject({ visitors: 3, triedDemo: 3, watchedTour: 1, ranDemo: 1 });
  });

  it("runs its days midnight to midnight Pacific time, not UTC", () => {
    const db = openDb(":memory:");
    let at = new Date("2026-12-02T01:36:00Z"); // 5:36 pm on Tuesday, Dec 1, in California
    const visitors = createVisitors({ db, now: () => at });
    visitors.arrived({ ip: "1.1.1.1", userAgent: PHONE, path: "/" });
    expect(visitors.lastDays(1)[0]).toMatchObject({ day: "2026-12-01", visitors: 1 });

    at = new Date("2026-12-02T08:05:00Z"); // 12:05 am on Wednesday, Dec 2
    visitors.arrived({ ip: "1.1.1.1", userAgent: PHONE, path: "/" });
    expect(visitors.lastDays(2).map((d) => [d.day, d.visitors])).toEqual([
      ["2026-12-01", 1],
      ["2026-12-02", 1],
    ]);
  });

  it("lists every Pacific day once across a change of the clocks", () => {
    const db = openDb(":memory:");
    const visitors = createVisitors({ db, now: () => new Date("2026-11-03T07:30:00Z") }); // 11:30 pm Nov 2, after Nov 1's change
    expect(visitors.lastDays(4).map((d) => d.day)).toEqual(["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
  });

  it("lists the last days oldest first, with a row for every day even when nobody came", () => {
    const { visitors, nextDay } = setup();
    visitors.arrived({ ip: "1.2.3.4", userAgent: PHONE, path: "/" });
    nextDay();
    nextDay();
    visitors.arrived({ ip: "1.2.3.4", userAgent: PHONE, path: "/" });
    visitors.arrived({ ip: "5.6.7.8", userAgent: PHONE, path: "/" });

    expect(visitors.lastDays(4).map((d) => [d.day, d.visitors])).toEqual([
      ["2026-11-22", 0],
      ["2026-11-23", 1],
      ["2026-11-24", 0],
      ["2026-11-25", 2],
    ]);
  });
});

describe("Visitors, on the server", () => {
  it("counts a browser loading the app's pages, but not an admin checking the stats, and shows them on the Stats page", async () => {
    const webRoot = mkdtempSync(join(tmpdir(), "visitors-web-"));
    writeFileSync(join(webRoot, "index.html"), "<!doctype html><title>Elephant Exchange</title>");
    const { sent, mailer } = capturingMailer();
    const { app } = createServer({ dbPath: ":memory:", mailer, webRoot, adminEmails: ["jim@example.org"] });
    const jim = await signIn(app, sent, "jim@example.org");
    const load = (path: string, headers: Record<string, string> = {}) => app.request(path, { headers: { "user-agent": PHONE, ...headers } });

    expect((await load("/try?ref=linkedin")).status).toBe(200);
    await load("/games/a.xyz"); // the same visitor again
    await load("/", { "user-agent": "LinkedInBot/1.0 (compatible; Mozilla/5.0)" });
    await load("/admin/stats", { cookie: jim });

    const stats = (await (await app.request("/api/admin/stats", { headers: { cookie: jim } })).json()) as { visitors: { visitors: number; demo: number; fromLinks: number; previews: number }[] };
    expect(stats.visitors).toHaveLength(14);
    expect(stats.visitors.at(-1)).toMatchObject({ visitors: 1, demo: 1, fromLinks: 1, previews: 1 });
  });

  it("hears from the browser when a visitor moves to the demo or arrived from a link, counting each once with the page load", async () => {
    const webRoot = mkdtempSync(join(tmpdir(), "visitors-web-"));
    writeFileSync(join(webRoot, "index.html"), "<!doctype html><title>Elephant Exchange</title>");
    const { sent, mailer } = capturingMailer();
    const { app } = createServer({ dbPath: ":memory:", mailer, webRoot, adminEmails: ["jim@example.org"] });
    const jim = await signIn(app, sent, "jim@example.org");
    const tell = (body: object, headers: Record<string, string> = {}) =>
      app.request("/api/stats/visit", { method: "POST", headers: { "content-type": "application/json", "user-agent": PHONE, ...headers }, body: JSON.stringify(body) });
    const today = async () =>
      ((await (await app.request("/api/admin/stats", { headers: { cookie: jim } })).json()) as { visitors: { visitors: number; triedDemo: number; fromLinks: number }[]; sources: { ref: string; visits: number }[] });

    // Lands on the front page from the Facebook post, then taps Try a Demo.
    await app.request("/?ref=facebook", { headers: { "user-agent": PHONE } });
    expect((await tell({ ref: "facebook" })).status).toBe(204);
    expect((await tell({ demo: true })).status).toBe(204);
    await tell({ demo: true }, { cookie: jim }); // Jim checking: not counted

    const stats = await today();
    expect(stats.visitors.at(-1)).toMatchObject({ visitors: 1, triedDemo: 1, fromLinks: 1 });
    expect(stats.sources).toEqual([{ ref: "facebook", visits: 1, signUps: 0 }]);
  });

  it("counts a visitor who starts the guided tour or a demo Game, but not a signed-in admin", async () => {
    const { sent, mailer } = capturingMailer();
    const { app } = createServer({ dbPath: ":memory:", mailer, adminEmails: ["jim@example.org"] });
    const jim = await signIn(app, sent, "jim@example.org");
    const as = (cookie: string, body: object) => ({ ...post(body, cookie), headers: { ...post(body, cookie).headers, "user-agent": PHONE } });
    const visitor = async () => (await app.request("/api/demo/visitor", as("", {}))).headers.get("set-cookie")!.match(/^session=[^;]+/)![0];
    const newGame = (cookie: string, body: object) => app.request("/api/games", as(cookie, { name: "Demo game", settings: { activeSlots: 1, maxSteals: 3 }, demo: true, ...body }));

    const ann = await visitor();
    expect((await newGame(ann, { demoStart: "guided" })).status).toBe(201);
    expect((await newGame(ann, {})).status).toBe(201); // the tour's Restart: not another tour
    expect((await newGame(ann, { demoStart: "self" })).status).toBe(201);
    await newGame(jim, { demoStart: "self" }); // Jim trying it: not counted

    const stats = (await (await app.request("/api/admin/stats", { headers: { cookie: jim } })).json()) as { visitors: { watchedTour: number; ranDemo: number }[] };
    expect(stats.visitors.at(-1)).toMatchObject({ watchedTour: 1, ranDemo: 1 });
  });
});
