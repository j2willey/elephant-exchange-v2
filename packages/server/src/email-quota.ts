import { and, like, sql } from "drizzle-orm";
import type { Mailer } from "./auth.js";
import { dailyCounts, type Db } from "./db.js";

/** Resend's free plan allows 3,000 emails a month. */
export const DEFAULT_MONTHLY_LIMIT = 3000;
/** Warn once the month's emails reach this share of the plan's limit. */
const WARN_AT = 0.8;

const SENT = "sentEmails";
const ALERTED = "emailAlert:";
type Kind = "sendSignInLink" | "sendInvitation" | "sendFeedbackRequest" | "sendContactMessage";

/**
 * Counts every email the mailer sends (by UTC day, kept in daily_counts) and emails the admins:
 * - once a month, when the month's emails reach 80% of the plan's monthly limit, so it's upgraded in time;
 * - once a day, the moment someone is actually turned away (Resend refused, or the app's own daily cap).
 * An alert that fails is logged and never stops the email it rode on.
 */
export function watchQuota(
  inner: Mailer,
  { db, now, monthlyLimit, admins }: { db: Db; now: () => Date; monthlyLimit: number; admins: readonly string[] },
) {
  const today = () => now().toISOString().slice(0, 10);
  const thisMonth = () => today().slice(0, 7);

  function count() {
    db.insert(dailyCounts)
      .values({ day: today(), name: SENT, count: 1 })
      .onConflictDoUpdate({ target: [dailyCounts.day, dailyCounts.name], set: { count: sql`${dailyCounts.count} + 1` } })
      .run();
  }

  function sentThisMonth(): number {
    return db
      .select({ n: sql<number>`coalesce(sum(${dailyCounts.count}), 0)` })
      .from(dailyCounts)
      .where(and(like(dailyCounts.day, `${thisMonth()}-%`), like(dailyCounts.name, `${SENT}%`)))
      .get()!.n;
  }

  /** True the first time it's asked for this key in this period (a day, or a month): the "at most once". */
  function firstTime(key: string, period: string): boolean {
    return db.insert(dailyCounts).values({ day: period, name: ALERTED + key, count: 1 }).onConflictDoNothing().run().changes === 1;
  }

  async function tell(title: string, intro: string) {
    console.warn(`Email alert: ${title}`);
    if (!inner.sendAlert || admins.length === 0) return;
    const text =
      `${intro}\n\nSent this month: ${sentThisMonth()} of ${monthlyLimit}.\n\n` +
      `If this looks like real Hosts rather than demos, upgrade the Resend plan, then raise RESEND_MONTHLY_LIMIT ` +
      `and SIGNIN_LINKS_PER_DAY in the droplet's .env and restart.`;
    await inner.sendAlert(admins, `Elephant Exchange: ${title}`, text).catch((e: unknown) => console.error("Email alert failed", e));
  }

  async function check() {
    const month = sentThisMonth();
    const level = Math.ceil(monthlyLimit * WARN_AT);
    if (month >= level && firstTime("monthly", thisMonth())) {
      await tell(`${month} emails sent this month`, `Elephant Exchange has sent ${month} emails through Resend this month, ${Math.round(WARN_AT * 100)}% of the plan's ${monthlyLimit}.`);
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
        count();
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
  return { mailer, turnedAway };
}
