import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import { frontPageSwitches, gameStats, type Db } from "./db.js";
import type { createFeedback, Testimonial } from "./feedback.js";
import { PLAYED, type createStats } from "./stats.js";

/** What Jim can switch on or off for the front page. Both start off. */
export const FRONT_PAGE_SWITCHES = ["counter", "testimonials"] as const;
export type FrontPageSwitch = (typeof FRONT_PAGE_SWITCHES)[number];

/** The counter's figures are worked out again at most this often, so a busy front page doesn't redo them per visit. */
export const COUNTER_FRESH_MS = 10 * 60_000;

/** How many real swaps have been played to the end, the steals in them, and the Players in them all. */
export interface SwapCounter {
  games: number;
  steals: number;
  players: number;
}

/** What the front page shows of these, as anyone may see it: null and [] while they're switched off. */
export interface FrontPage {
  counter: SwapCounter | null;
  testimonials: Testimonial[];
}

/** The admin's view: each switch, and what it would show if it were on. */
export interface FrontPageAdmin {
  counter: { on: boolean; figures: SwapCounter };
  testimonials: { on: boolean; published: number };
}

/**
 * The front page's counter strip and testimonials, each hidden until Jim switches it on. The counter counts only
 * real parties played to the end: never demos, test accounts, or Games Jim left out of the statistics (his own
 * trial runs), and only Games with enough Players and Picks to have really been played (stats.ts, PLAYED).
 */
export function createFrontPage(db: Db, now: () => Date, stats: Pick<ReturnType<typeof createStats>, "refresh">, said: Pick<ReturnType<typeof createFeedback>, "testimonials">) {
  let cached: { at: number; figures: SwapCounter } | null = null;

  function isOn(name: FrontPageSwitch): boolean {
    return db.select({ on: frontPageSwitches.on }).from(frontPageSwitches).where(eq(frontPageSwitches.name, name)).get()?.on ?? false;
  }

  function setOn(name: FrontPageSwitch, on: boolean) {
    const at = now();
    db.insert(frontPageSwitches)
      .values({ name, on, updatedAt: at })
      .onConflictDoUpdate({ target: frontPageSwitches.name, set: { on, updatedAt: at } })
      .run();
  }

  /** The figures, from the statistics (which outlive deleted Games), brought up to date if they're stale. */
  function figures(fresh = false): SwapCounter {
    const at = now().getTime();
    if (!fresh && cached && at - cached.at < COUNTER_FRESH_MS) return cached.figures;
    stats.refresh();
    const row = db
      .select({
        games: sql<number>`count(*)`,
        steals: sql<number>`coalesce(sum(${gameStats.steals}), 0)`,
        players: sql<number>`coalesce(sum(${gameStats.players}), 0)`,
      })
      .from(gameStats)
      .where(
        and(
          eq(gameStats.demo, false),
          eq(gameStats.test, false),
          eq(gameStats.excluded, false),
          isNotNull(gameStats.firstPickAt),
          isNotNull(gameStats.endedAt),
          gte(gameStats.players, PLAYED.players),
          gte(gameStats.picks, PLAYED.picks),
        ),
      )
      .get()!;
    const result = { games: row.games, steals: row.steals, players: row.players };
    cached = { at, figures: result };
    return result;
  }

  /** What the front page shows: only what's switched on. */
  function shown(): FrontPage {
    return {
      counter: isOn("counter") ? figures() : null,
      testimonials: isOn("testimonials") ? said.testimonials() : [],
    };
  }

  function admin(): FrontPageAdmin {
    return {
      counter: { on: isOn("counter"), figures: figures(true) },
      testimonials: { on: isOn("testimonials"), published: said.testimonials().length },
    };
  }

  return { isOn, setOn, figures, shown, admin };
}
