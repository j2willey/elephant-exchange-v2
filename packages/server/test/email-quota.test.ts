import { describe, expect, it } from "vitest";
import type { Mailer } from "../src/auth.js";
import { createServer } from "../src/server.js";
import { post } from "./support.js";

/** A server whose admin is Jim, keeping every email it would send, with a clock the test can move. */
function setup(emailMonthlyLimit: number, { refuse = false, limits = {} }: { refuse?: boolean; limits?: { perDay?: number } } = {}) {
  let clock = new Date("2026-12-01T09:00:00Z");
  const links: string[] = [];
  const alerts: { to: readonly string[]; subject: string; text: string }[] = [];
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
    emailMonthlyLimit,
    limits: { perIp: 1000, ...limits },
  });
  let n = 0;
  const askForLink = () => app.request("/api/auth/link", post({ email: `host${n++}@example.com` }));
  const sendLinks = async (count: number) => {
    for (let i = 0; i < count; i++) await askForLink();
  };
  const at = (iso: string) => void (clock = new Date(iso));
  return { links, alerts, askForLink, sendLinks, at };
}

describe("Alerts about email volume", () => {
  it("tells Jim once a month, at 80% of the plan's monthly limit, counting across days", async () => {
    const { alerts, sendLinks, at } = setup(10);
    await sendLinks(4);
    at("2026-12-15T12:00:00Z");
    await sendLinks(3);
    expect(alerts).toEqual([]);

    await sendLinks(1);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.to).toEqual(["jim@example.org"]);
    expect(alerts[0]!.subject).toBe("Elephant Exchange: 8 emails sent this month");
    expect(alerts[0]!.text).toContain("Sent this month: 8 of 10");

    at("2026-12-20T12:00:00Z");
    await sendLinks(3);
    expect(alerts).toHaveLength(1); // once a month, not once an email
    at("2027-01-02T12:00:00Z");
    await sendLinks(7);
    expect(alerts).toHaveLength(1); // a new month starts at nothing
  });

  it("tells him at once when Resend turns someone away, still telling the person it failed", async () => {
    const { alerts, askForLink } = setup(1000, { refuse: true });
    expect((await askForLink()).status).toBe(503);
    expect((await askForLink()).status).toBe(503);
    expect(alerts.map((a) => a.subject)).toEqual(["Elephant Exchange: someone couldn't get an email"]);
    expect(alerts[0]!.text).toMatch(/Resend refused/);
  });

  it("tells him when the app's own daily cap on sign-in links turns someone away", async () => {
    const { alerts, sendLinks, askForLink } = setup(1000, { limits: { perDay: 3 } });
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
    const { app } = createServer({ dbPath: ":memory:", mailer, adminEmails: ["jim@example.org"], emailMonthlyLimit: 1 });
    expect((await app.request("/api/auth/link", post({ email: "ann@example.com" }))).status).toBe(202);
  });
});
