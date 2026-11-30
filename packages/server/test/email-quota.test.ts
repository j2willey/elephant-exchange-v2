import { describe, expect, it } from "vitest";
import type { Mailer } from "../src/auth.js";
import { ntfyPush, parseThreshold, thresholdCount, type EmailQuota } from "../src/email-quota.js";
import { createServer } from "../src/server.js";
import { post } from "./support.js";

/** A server whose admin is Jim, keeping every email it would send, with a clock the test can move. */
function setup(emailQuota: Partial<EmailQuota>, { refuse = false, limits = {} }: { refuse?: boolean; limits?: { perDay?: number } } = {}) {
  let clock = new Date("2026-12-01T09:00:00Z");
  const links: string[] = [];
  const alerts: { to: readonly string[]; subject: string; text: string }[] = [];
  const pushes: { title: string; text: string }[] = [];
  const mailer: Mailer = {
    async sendSignInLink(email) {
      if (refuse) throw new Error("Resend refused the email: 429 daily_quota_exceeded");
      links.push(email);
    },
    async sendAlert(to, subject, text) {
      alerts.push({ to, subject, text });
    },
  };
  const { app } = createServer({
    dbPath: ":memory:",
    mailer,
    now: () => clock,
    adminEmails: ["Jim@example.org"],
    emailQuota,
    limits: { perIp: 1000, ...limits },
    alertPush: async (title, text) => void pushes.push({ title, text }),
  });
  let n = 0;
  const askForLink = () => app.request("/api/auth/link", post({ email: `host${n++}@example.com` }));
  const sendLinks = async (count: number) => {
    for (let i = 0; i < count; i++) await askForLink();
  };
  const at = (iso: string) => void (clock = new Date(iso));
  return { links, alerts, pushes, askForLink, sendLinks, at };
}

describe("Alerts about email volume", () => {
  it("tells Jim once, by email and push, when the day's emails reach the alert level", async () => {
    const { alerts, pushes, sendLinks } = setup({ perDay: 100, alertDaily: 5 });

    await sendLinks(4);
    expect(alerts).toEqual([]);

    await sendLinks(1);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.to).toEqual(["jim@example.org"]);
    expect(alerts[0]!.subject).toMatch(/5 emails sent today/);
    expect(alerts[0]!.text).toContain("Sent today (UTC): 5 of 100 a day");
    expect(alerts[0]!.text).toContain("sign-in links: 5");
    expect(pushes).toHaveLength(1);

    await sendLinks(10);
    expect(alerts).toHaveLength(1); // once a day, not once an email
  });

  it("tells him again the next day, if it happens again", async () => {
    const { alerts, sendLinks, at } = setup({ alertDaily: 3 });
    await sendLinks(3);
    at("2026-12-02T01:00:00Z");
    await sendLinks(2);
    expect(alerts).toHaveLength(1);
    await sendLinks(1);
    expect(alerts).toHaveLength(2);
  });

  it("takes the level as a share of the limit, too", async () => {
    const { alerts, sendLinks } = setup({ perDay: 10, alertDaily: "80%" });
    await sendLinks(7);
    expect(alerts).toEqual([]);
    await sendLinks(1);
    expect(alerts.map((a) => a.subject)).toEqual(["Elephant Exchange: 8 emails sent today"]);
  });

  it("watches the month too, once a month, counting across days", async () => {
    const { alerts, sendLinks, at } = setup({ alertDaily: 1000, perMonth: 10, alertMonthly: "50%" });
    await sendLinks(3);
    at("2026-12-15T12:00:00Z");
    await sendLinks(2);
    expect(alerts.map((a) => a.subject)).toEqual(["Elephant Exchange: 5 emails sent this month"]);
    at("2026-12-20T12:00:00Z");
    await sendLinks(3);
    expect(alerts).toHaveLength(1);
    at("2027-01-02T12:00:00Z");
    await sendLinks(4);
    expect(alerts).toHaveLength(1); // a new month starts at nothing
  });

  it("tells him at once when Resend turns someone away, still telling the person it failed", async () => {
    const { alerts, askForLink } = setup({ alertDaily: 1000 }, { refuse: true });
    expect((await askForLink()).status).toBe(503);
    expect((await askForLink()).status).toBe(503);
    expect(alerts.map((a) => a.subject)).toEqual(["Elephant Exchange: someone couldn't get an email"]);
    expect(alerts[0]!.text).toMatch(/Resend refused/);
  });

  it("tells him when the app's own daily cap on sign-in links turns someone away", async () => {
    const { alerts, sendLinks, askForLink } = setup({ alertDaily: 1000 }, { limits: { perDay: 3 } });
    await sendLinks(3);
    expect((await askForLink()).status).toBe(429);
    expect(alerts.map((a) => a.text)).toEqual([expect.stringContaining("SIGNIN_LINKS_PER_DAY")]);
  });

  it("never lets a failed alert stop the email it rode on", async () => {
    const mailer: Mailer = {
      async sendSignInLink() {},
      async sendAlert() {
        throw new Error("Resend is down");
      },
    };
    const { app } = createServer({ dbPath: ":memory:", mailer, adminEmails: ["jim@example.org"], emailQuota: { alertDaily: 1 } });
    expect((await app.request("/api/auth/link", post({ email: "ann@example.com" }))).status).toBe(202);
  });
});

describe("Email alert settings", () => {
  it("reads a count or a share, and refuses anything else", () => {
    expect(parseThreshold("10")).toBe(10);
    expect(parseThreshold(" 80% ")).toBe("80%");
    expect(() => parseThreshold("ten")).toThrow(/count/);
    expect(thresholdCount("80%", 100)).toBe(80);
    expect(thresholdCount("90%", 3000)).toBe(2700);
    expect(thresholdCount(0, 100)).toBe(1);
  });

  it("pushes to an ntfy topic with a title", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response("{}");
    }) as unknown as typeof globalThis.fetch;
    await ntfyPush("https://ntfy.sh/elephant-test", fetch)("5 emails sent today", "details");
    expect(calls[0]!.url).toBe("https://ntfy.sh/elephant-test");
    expect(new Headers(calls[0]!.init.headers).get("title")).toBe("5 emails sent today");
    expect(calls[0]!.init.body).toBe("details");
  });
});
