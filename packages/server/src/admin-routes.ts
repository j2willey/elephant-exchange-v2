import { and, asc, count, desc, eq, inArray, isNotNull, like, sql } from "drizzle-orm";
import { Hono } from "hono";
import { phase, roster } from "@elephant/rules";
import { gameHosts, gameNames, gamePlayers, games, organizations, sessions, signInLinks, users, type Db } from "./db.js";
import type { createFeedback } from "./feedback.js";
import type { createFrontPage } from "./front-page.js";
import type { GameStore, LoadedGame } from "./game-store.js";
import { parseBody } from "./http.js";
import type { themeStore } from "./photos.js";
import { excludeBody, frontPageSwitchBody, publishBody } from "./schemas.js";
import { classify, OURS_HEADER, type SignalStore } from "./signals.js";
import { isTestEmail, isVisitor, VISITOR_DOMAIN, type createStats } from "./stats.js";
import { healthWarnings, type ServerHealth } from "./system.js";
import type { VisitorDay } from "./visitors.js";
import type * as Wire from "./wire.js";

/**
 * The admin pages' routes: People, Games, Stats, System, Feedback, deleting a Game and clearing out test data. Only
 * for ADMIN_EMAILS: the server checks that before any of these is reached.
 */
export function adminRoutes(deps: {
  db: Db;
  now: () => Date;
  /** The Game as it stands now (it must exist). */
  load: (id: string) => LoadedGame;
  stats: ReturnType<typeof createStats>;
  said: ReturnType<typeof createFeedback>;
  /** The front page's counter strip and testimonials, and their on/off switches. */
  frontPage: ReturnType<typeof createFrontPage>;
  /** This server's health, as the System page shows it. */
  health: () => ServerHealth;
  /** The day's cap on sign-in emails, and the bytes the Photos take, for the Stats page. */
  signInEmailCap: number;
  photoBytes: () => number;
  /** Removes a Game and everything kept for it (games.ts). */
  deleteGame: (id: string) => void;
  /** The last `n` days' unique visitors (visitors.ts). */
  visitorDays: (n: number) => VisitorDay[];
  /** Demo visitors' signals, and our own marker (signals.ts). */
  signals: SignalStore;
  /** Where people open the app, for the marker link. */
  baseUrl: string;
  store: Pick<GameStore, "clear">;
  themeImages: ReturnType<typeof themeStore>;
  /** Demo visitors' accounts and demo Games (server.ts): what Delete demo data would delete, and deleting it after a backup. */
  demoData: {
    preview: () => { games: number; visitors: number; photos: number };
    remove: () => Promise<{ games: number; visitors: number; photos: number; backup: string | null }>;
  };
}) {
  const { db, now, load, stats, said, frontPage, health, signInEmailCap, photoBytes, deleteGame, visitorDays, signals, baseUrl, store, themeImages, demoData } = deps;
  const routes = new Hono();

  /** Everyone who has signed in, newest first: when, whether a feedback email is OK, and what they've made. */
  routes.get("/api/admin/people", (c) => {
    const hosted = db
      .select({ email: gameHosts.email, demo: games.demo, n: count() })
      .from(gameHosts)
      .innerJoin(games, eq(games.id, gameHosts.gameId))
      .where(eq(gameHosts.role, "host"))
      .groupBy(gameHosts.email, games.demo)
      .all();
    const orgs = db.select({ email: organizations.organizerEmail, name: organizations.name }).from(organizations).orderBy(asc(organizations.createdAt)).all();
    // Demo visitors aren't people who signed in: they're counted on the Stats page instead.
    const people = db.select().from(users).orderBy(desc(users.createdAt)).all().filter((u) => !isVisitor(u.email));
    const { namesOf, playedIn } = namesAndPlays();
    return c.json(
      people.map((u) => ({
        email: u.email,
        names: [...(namesOf.get(u.email) ?? [])],
        firstSeen: u.createdAt.toISOString(),
        lastSignIn: u.lastSignInAt?.toISOString() ?? null,
        feedbackOk: u.feedbackOk,
        tipNoteRead: u.tipNoteRead,
        games: hosted.find((h) => h.email === u.email && !h.demo)?.n ?? 0,
        played: playedIn.get(u.email)?.size ?? 0,
        demoGames: hosted.find((h) => h.email === u.email && h.demo)?.n ?? 0,
        organizations: orgs.filter((o) => o.email === u.email).map((o) => o.name),
      }) satisfies Wire.AdminPerson),
    );
  });

  /**
   * The names each person went by in Games that aren't demos, so a feedback email can say "Hi Ann": the Player they
   * joined as or the Host says they play as, else the name they gave as a Guest. And the Games each played in.
   */
  function namesAndPlays() {
    const demos = new Set(db.select({ id: games.id }).from(games).where(eq(games.demo, true)).all().map((g) => g.id));
    const notDemo = <T extends { gameId: string }>(rows: T[]) => rows.filter((r) => !demos.has(r.gameId));
    const playing = notDemo([
      ...db.select({ gameId: gamePlayers.gameId, email: gamePlayers.email, playerId: gamePlayers.playerId }).from(gamePlayers).all(),
      ...db
        .select({ gameId: gameHosts.gameId, email: gameHosts.email, playerId: gameHosts.playerId })
        .from(gameHosts)
        .where(isNotNull(gameHosts.playerId))
        .all(),
    ]);
    const guests = notDemo(db.select({ gameId: gameNames.gameId, email: gameNames.email, name: gameNames.name }).from(gameNames).where(isNotNull(gameNames.name)).all());
    const states = new Map<string, LoadedGame["state"]>();
    const stateOf = (gameId: string) => {
      if (!states.has(gameId)) states.set(gameId, load(gameId).state);
      return states.get(gameId)!;
    };
    const namesOf = new Map<string, Set<string>>();
    const playedIn = new Map<string, Set<string>>();
    const addName = (email: string, name: string | null | undefined) => {
      const trimmed = name?.trim();
      if (trimmed) namesOf.set(email, (namesOf.get(email) ?? new Set()).add(trimmed));
    };
    for (const p of playing) {
      const name = stateOf(p.gameId).players.find((player) => player.id === p.playerId)?.name;
      if (name === undefined) continue; // taken off the Roster since
      playedIn.set(p.email, (playedIn.get(p.email) ?? new Set()).add(p.gameId));
      addName(p.email, name);
    }
    for (const g of guests) if (!namesOf.has(g.email)) addName(g.email, g.name);
    return { namesOf, playedIn };
  }

  /** Each demo visitor's demo Games, by email. */
  function demoGamesOf(): Map<string, number> {
    const rows = db
      .select({ email: gameHosts.email, n: count() })
      .from(gameHosts)
      .innerJoin(games, eq(games.id, gameHosts.gameId))
      .where(and(eq(gameHosts.role, "host"), eq(games.demo, true), like(gameHosts.email, `%@${VISITOR_DOMAIN}`)))
      .groupBy(gameHosts.email)
      .all();
    return new Map(rows.map((r) => [r.email, r.n]));
  }

  /** Every Game, newest first, with its Host, who they seem to be, and how far along it is. */
  routes.get("/api/admin/games", (c) => {
    const rows = db
      .select({ id: games.id, demo: games.demo, createdAt: games.createdAt, host: gameHosts.email })
      .from(games)
      .leftJoin(gameHosts, and(eq(gameHosts.gameId, games.id), eq(gameHosts.role, "host")))
      .orderBy(desc(games.createdAt), desc(sql`${games}.rowid`))
      .all();
    const visitorEmails = [...new Set(rows.flatMap((r) => (r.host && isVisitor(r.host) ? [r.host] : [])))];
    const signalsOf = signals.of(visitorEmails);
    const demoGames = demoGamesOf();
    const at = now();
    const whoOf = (host: string): { who: Wire.AdminGame["who"]; why: string } => {
      if (isVisitor(host)) {
        const { kind, why } = classify(signalsOf.get(host), demoGames.get(host) ?? 0, at);
        return { who: kind, why };
      }
      return { who: !host || isTestEmail(host) ? "test" : "person", why: "" };
    };
    return c.json(
      rows.map((r) => {
        const game = load(r.id)!;
        return {
          id: r.id,
          name: game.name,
          demo: r.demo,
          host: r.host ?? "",
          ...whoOf(r.host ?? ""),
          phase: phase(game.state),
          players: roster(game.state).length,
          createdAt: r.createdAt.toISOString(),
        } satisfies Wire.AdminGame;
      }),
    );
  });

  /**
   * Every demo visitor (stand-in accounts, kept VISITOR_DAYS), newest first, each labelled a person, automated, ours
   * or not sure (signals.ts); and the marker that makes a browser or a test ours.
   */
  routes.get("/api/admin/visitors", (c) => {
    const rows = db.select({ email: users.email, createdAt: users.createdAt }).from(users).where(like(users.email, `%@${VISITOR_DOMAIN}`)).orderBy(desc(users.createdAt), desc(sql`${users}.rowid`)).all();
    const signalsOf = signals.of(rows.map((r) => r.email));
    const demoGames = demoGamesOf();
    const at = now();
    return c.json({
      visitors: rows.map((r) => {
        const s = signalsOf.get(r.email);
        const games = demoGames.get(r.email) ?? 0;
        return {
          email: r.email,
          ...(({ kind, why }) => ({ kind, why }))(classify(s, games, at)),
          firstSeen: r.createdAt.toISOString(),
          games,
          taps: s?.taps ?? 0,
          scrolls: s?.scrolls ?? 0,
          seconds: s?.seconds ?? 0,
        };
      }),
      oursLink: `${baseUrl}/?ours=${encodeURIComponent(signals.oursKey)}`,
      oursHeader: OURS_HEADER,
      oursKey: signals.oursKey,
    } satisfies Wire.AdminVisitors);
  });

  /** The usage statistics (ADR-0005), brought up to date first. */
  routes.get("/api/admin/stats", (c) => {
    stats.refresh();
    return c.json(stats.summary({ signInEmailCap, photoBytes: photoBytes(), ratings: said.hostRatings(), visitors: visitorDays(14) }));
  });


  /**
   * The System page: every server's health, with what's wrong in words. Just this server for now; with more, this
   * is where the first would ask each of the others for theirs (docs/scale-plan.md, "Watching the servers").
   */
  routes.get("/api/admin/system", (c) => {
    c.header("Cache-Control", "no-store");
    const at = now();
    const servers = [health()].map((s) => ({ ...s, warnings: healthWarnings(s, at) }));
    return c.json({ checkedAt: at.toISOString(), servers });
  });

  /** What Hosts and guests said, newest first, with the averages. */
  routes.get("/api/admin/feedback", (c) => c.json(said.summary()));

  /** Puts a testimonial on the front page, or takes it down: only one its writer said may be quoted. */
  routes.post("/api/admin/feedback/:id/published", async (c) => {
    const body = await parseBody(c, publishBody);
    if (!body.ok) return body.res;
    if (!said.setPublished(c.req.param("id"), body.data.published)) return c.json({ error: "Not something that may be quoted" }, 409);
    return c.body(null, 204);
  });

  /** The front page's switches, and what each would show. */
  routes.get("/api/admin/front-page", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(frontPage.admin() satisfies Wire.FrontPageAdmin);
  });

  /** Switches the counter strip or the testimonials on the front page on or off. */
  routes.post("/api/admin/front-page", async (c) => {
    const body = await parseBody(c, frontPageSwitchBody);
    if (!body.ok) return body.res;
    frontPage.setOn(body.data.name, body.data.on);
    return c.json(frontPage.admin() satisfies Wire.FrontPageAdmin);
  });

  /** Leaves a Game out of the statistics (Jim's trial runs), or puts it back. */
  routes.post("/api/admin/stats/games/:id", async (c) => {
    const body = await parseBody(c, excludeBody);
    if (!body.ok) return body.res;
    if (!stats.setExcluded(c.req.param("id"), body.data.excluded)) return c.json({ error: "No such Game" }, 404);
    return c.body(null, 204);
  });


  routes.delete("/api/admin/games/:id", (c) => {
    const id = c.req.param("id");
    if (!db.select({ id: games.id }).from(games).where(eq(games.id, id)).get()) return c.json({ error: "No such Game" }, 404);
    deleteGame(id);
    return c.body(null, 204);
  });

  /** What Delete demo data would delete, to show before it's confirmed. */
  routes.get("/api/admin/demo-data", (c) => c.json(demoData.preview()));

  /** Deletes the demo visitors and their demo Games, after a backup (named in the answer). Real Games stay. */
  routes.post("/api/admin/demo-data/delete", async (c) => {
    try {
      return c.json(await demoData.remove());
    } catch (e) {
      console.error("Delete demo data: the backup failed, so nothing was deleted", e);
      return c.json({ error: "The backup failed, so nothing was deleted." }, 500);
    }
  });

  /**
   * Clears out what the smoke test leaves behind: everyone with an @example.com address (a domain nobody can
   * really have), the Games they host and the Organizations they run. Games of anyone else are kept.
   */
  routes.post("/api/admin/test-data/delete", (c) => {
    const testers = like(sql`lower(${users.email})`, "%@example.com");
    const people = db.select({ id: users.id, email: users.email }).from(users).where(testers).all();
    const emails = people.map((p) => p.email);
    const testGames = emails.length
      ? db.selectDistinct({ id: gameHosts.gameId }).from(gameHosts).where(and(eq(gameHosts.role, "host"), inArray(gameHosts.email, emails))).all()
      : [];
    for (const { id } of testGames) deleteGame(id);
    const testOrgs = emails.length ? db.select({ id: organizations.id }).from(organizations).where(inArray(organizations.organizerEmail, emails)).all() : [];
    for (const { id } of testOrgs) stats.orgDeleted(id);
    db.transaction((tx) => {
      for (const { id } of testOrgs) {
        tx.update(games).set({ orgId: null }).where(eq(games.orgId, id)).run();
        tx.delete(organizations).where(eq(organizations.id, id)).run();
      }
      if (people.length) {
        tx.delete(sessions).where(inArray(sessions.userId, people.map((p) => p.id))).run();
        tx.delete(signInLinks).where(inArray(signInLinks.email, emails)).run();
        tx.delete(users).where(inArray(users.id, people.map((p) => p.id))).run();
      }
    });
    for (const { id } of testOrgs) for (const kind of ["logo", "background"] as const) themeImages.remove(`org-${id}`, kind);
    // Games that showed a removed Organization's Theme are rebuilt without it.
    store.clear();
    return c.json({ people: people.length, games: testGames.length, organizations: testOrgs.length });
  });

  return routes;
}
