/**
 * The statistics' days: midnight to midnight Pacific time (Jim's), as YYYY-MM-DD. Daylight saving is handled by
 * the time zone, so a day is 23 or 25 hours twice a year. (The email quota keeps UTC days: Resend counts that way.)
 */
export const STATS_TIME_ZONE = "America/Los_Angeles";

const format = new Intl.DateTimeFormat("en-CA", { timeZone: STATS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** The Pacific day `at` falls on. */
export const dayOf = (at: Date): string => format.format(at);

/** The day `n` calendar days before `day` (both YYYY-MM-DD). */
export function daysBefore(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}
