import { and, eq, like, sql } from "drizzle-orm";
import type { Mailer } from "./auth.js";
import { dailyCounts, type Db } from "./db.js";

/**
 * When Jim wants to hear about email volume: a count ("10"), or a share of the limit ("80%").
 * The point is to upgrade Resend only once real Hosts need it, and before anyone is turned away.
 */
export type Threshold = number | `${number}%`;

/** The email plan's limits, and when to say something about them. Resend's free plan: 100 a day, 3,000 a month. */
export interface EmailQuota {
  perDay: number;
  perMonth: number;
  /** Alert (once a UTC day) when the day's emails reach this. */
  alertDaily: Threshold;
  /** Alert (once a calendar month) when the month's emails reach this. */
  alertMonthly: Threshold;
}

export const DEFAULT_QUOTA: EmailQuota = { perDay: 100, perMonth: 3000, alertDaily: 10, alertMonthly: "80%" };

/** Reads a threshold from a setting: "10" or "80%". Throws on anything else, so a typo shows at start-up. */
export function parseThreshold(text: string): Threshold {
  const t = text.trim();
  if (/^\d+(\.\d+)?%$/.test(t)) return t as `${number}%`;
  if (/^\d+$/.test(t)) return Number(t);
  throw new Error(`An email alert threshold is a count ("10") or a share of the limit ("80%"), not "${text}"`);
}

/** The count a threshold stands for, against this limit (at least 1). */
export function thresholdCount(t: Threshold, limit: number): number {
  return Math.max(1, typeof t === "number" ? t : Math.ceil((limit * Number.parseFloat(t)) / 100));
}

/** Sends an alert somewhere other than email, such as a phone. */
export type PushAlert = (title: string, text: string) => Promise<void>;

/**
 * A push to a phone through ntfy (https://ntfy.sh): no account, just the app subscribed to the same topic. `url` is
 * the topic's address, such as https://ntfy.sh/elephant-alerts-k3v9q2; pick a name nobody would guess.
 */
export function ntfyPush(url: string, fetch: typeof globalThis.fetch = globalThis.fetch): PushAlert {
  return async (title, text) => {
    const res = await fetch(url, {
      method: "POST",
      // Header values must be plain ASCII.
      headers: { title: title.replace(/[^\x20-\x7e]/g, ""), priority: "high", tags: "email" },
      body: text,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`ntfy refused the alert: ${res.status}`);
  };
}

const SENT = "sentEmails:";
const ALERTED = "emailAlert:";
type Kind = "sendSignInLink" | "sendInvitation" | "sendFeedbackRequest" | "sendContactMessage";
const KIND_NAMES: Record<Kind | "sendAlert", string> = {
  sendSignInLink: "sign-in links",
  sendInvitation: "guest invitations",
  sendFeedbackRequest: "feedback requests",
  sendContactMessage: "contact-form messages",
  sendAlert: "these alerts",
};

/**
 * Counts every email the mailer sends (by UTC day, kept in daily_counts) and tells Jim, by email to the admins and
 * by push if set up, when the day's or month's count reaches its threshold: at most once a day, and once a month.
 * Also tells him, once a day, the moment someone is actually turned away (Resend refused, or the app's own cap).
 * An alert that fails is logged and never stops the email it rode on.
 */
export function watchQuota(
  inner: Mailer,
  {
    db,
    now,
    quota,
    admins,
    push,
  }: { db: Db; now: () => Date; quota: EmailQuota; admins: readonly string[]; push?: PushAlert | undefined },
) {
  const today = () => now().toISOString().slice(0, 10);
  const thisMonth = () => today().slice(0, 7);

  function count(kind: string) {
    db.insert(dailyCounts)
      .values({ day: today(), name: SENT + kind, count: 1 })
      .onConflictDoUpdate({ target: [dailyCounts.day, dailyCounts.name], set: { count: sql`${dailyCounts.count} + 1` } })
      .run();
  }

  /** Emails sent today, in all and by kind; and this month. */
  function usage() {
    const byKind = db
      .select({ name: dailyCounts.name, count: dailyCounts.count })
      .from(dailyCounts)
      .where(and(eq(dailyCounts.day, today()), like(dailyCounts.name, `${SENT}%`)))
      .all()
      .map((r) => ({ kind: r.name.slice(SENT.length), count: r.count }));
    const month = db
      .select({ n: sql<number>`coalesce(sum(${dailyCounts.count}), 0)` })
      .from(dailyCounts)
      .where(and(like(dailyCounts.day, `${thisMonth()}-%`), like(dailyCounts.name, `${SENT}%`)))
      .get()!.n;
    return { today: byKind.reduce((n, r) => n + r.count, 0), month, byKind };
  }

  /** True the first time it's asked for this key in this period (a day, or a month): the "at most once". */
  function firstTime(key: string, period: string): boolean {
    return db.insert(dailyCounts).values({ day: period, name: ALERTED + key, count: 1 }).onConflictDoNothing().run().changes === 1;
  }

  async function tell(title: string, intro: string) {
    const u = usage();
    const breakdown = u.byKind.map((r) => `  ${KIND_NAMES[r.kind as Kind] ?? r.kind}: ${r.count}`).join("\n");
    const text =
      `${intro}\n\n` +
      `Sent today (UTC): ${u.today} of ${quota.perDay} a day.\n${breakdown ? `${breakdown}\n` : ""}` +
      `Sent this month: ${u.month} of ${quota.perMonth} a month.\n\n` +
      `If this looks like real Hosts rather than demos, upgrade the Resend plan, then raise RESEND_DAILY_LIMIT, ` +
      `RESEND_MONTHLY_LIMIT and SIGNIN_LINKS_PER_DAY in the droplet's .env and restart. ` +
      `To hear about it later or sooner, change EMAIL_ALERT_DAILY and EMAIL_ALERT_MONTHLY.`;
    console.warn(`Email alert: ${title}`);
    const sends: Promise<void>[] = [];
    if (inner.sendAlert && admins.length > 0) {
      sends.push(inner.sendAlert(admins, `Elephant Exchange: ${title}`, text).then(() => count("sendAlert")));
    }
    if (push) sends.push(push(title, text));
    for (const r of await Promise.allSettled(sends)) if (r.status === "rejected") console.error("Email alert failed", r.reason);
  }

  async function check() {
    const u = usage();
    const daily = thresholdCount(quota.alertDaily, quota.perDay);
    const monthly = thresholdCount(quota.alertMonthly, quota.perMonth);
    if (u.today >= daily && firstTime("daily", today())) {
      await tell(`${u.today} emails sent today`, `Elephant Exchange has sent ${u.today} emails through Resend today, reaching your alert level of ${daily}.`);
    }
    if (u.month >= monthly && firstTime("monthly", thisMonth())) {
      await tell(`${u.month} emails sent this month`, `Elephant Exchange has sent ${u.month} emails through Resend this month, reaching your alert level of ${monthly}.`);
    }
  }

  /** Someone was turned away just now: say so, once a day. */
  async function turnedAway(why: string) {
    if (firstTime("turnedAway", today())) await tell("someone couldn't get an email", `Someone was just turned away: ${why}.`);
  }

  function wrap<K extends Kind>(kind: K) {
    const send = inner[kind] as ((...args: unknown[]) => Promise<void>) | undefined;
    if (!send) return {};
    return {
      [kind]: async (...args: unknown[]) => {
        try {
          await send.apply(inner, args);
        } catch (err) {
          if (/\b429\b/.test(String(err))) await turnedAway("Resend refused an email (429, most likely the plan's limit)");
          throw err;
        }
        count(kind);
        await check().catch((e: unknown) => console.error("Email alert failed", e));
      },
    };
  }

  const mailer = {
    ...inner,
    ...wrap("sendSignInLink"),
    ...wrap("sendInvitation"),
    ...wrap("sendFeedbackRequest"),
    ...wrap("sendContactMessage"),
  } as Mailer;
  return { mailer, usage, turnedAway };
}
