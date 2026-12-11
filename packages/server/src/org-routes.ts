import { randomBytes } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { games, organizations, type Db } from "./db.js";
import type { GameStore, OrgTheme } from "./game-store.js";
import { parseBody, photoSizeLimit } from "./http.js";
import { isThemeImage, type ThemeImage, type themeStore } from "./photos.js";
import { orgBody, orgEdit } from "./schemas.js";
import { isVisitor, type createStats } from "./stats.js";
import type * as Wire from "./wire.js";

/**
 * The routes about Organizations: creating one, listing the ones someone organizes, renaming or recoloring one,
 * deleting one, and its Theme images (logo and background). Only its Organizer may change an Organization.
 */
export function orgRoutes(deps: {
  db: Db;
  now: () => Date;
  stats: ReturnType<typeof createStats>;
  store: GameStore;
  themeImages: ReturnType<typeof themeStore>;
  /** Who is asking: the signed-in person, or the made-up Player a demo page's sample phone is. */
  signedInAs: (c: Context) => string | undefined;
  /** An Organization's Theme as it stands, with its id and name; null if there's no such Organization. */
  orgTheme: (orgId: string) => OrgTheme | null;
  /** Whether this person is the Organization's Organizer. */
  organizes: (orgId: string, email: string) => boolean;
  /** Brings every Game showing this Organization's look up to date on every screen. */
  orgChanged: (orgId: string) => void;
  /** Serves a Theme image at its versioned address. */
  themeImage: (c: Context, owner: string, kind: ThemeImage, version: string | null | undefined) => Response;
  /** Stores or removes a Theme image: its new version, or the response to send instead. */
  changeThemeImage: (c: Context, method: "put" | "delete", owner: string, kind: ThemeImage) => Promise<{ version: string | null } | Response>;
}) {
  const { db, now, stats, store, themeImages, signedInAs, orgTheme, organizes, orgChanged, themeImage, changeThemeImage } = deps;
  const routes = new Hono();

  // Organizations: anyone signed in may create one, and is then its Organizer, the only one who can change it.
  const orgView = (o: OrgTheme): Wire.MyOrg => ({
    id: o.id,
    name: o.name,
    color: o.color,
    page: o.page,
    logoUrl: o.logo ? `/api/orgs/${o.id}/logo?v=${o.logo}` : null,
    backgroundUrl: o.background ? `/api/orgs/${o.id}/background?v=${o.background}` : null,
  });

  routes.post("/api/orgs", async (c) => {
    const email = signedInAs(c);
    if (!email || isVisitor(email)) return c.json({ error: "Sign in first" }, 401);
    const body = await parseBody(c, orgBody);
    if (!body.ok) return body.res;
    const id = randomBytes(12).toString("base64url");
    db.insert(organizations).values({ id, name: body.data.name, organizerEmail: email, createdAt: now() }).run();
    stats.recordOrg(id);
    return c.json({ id }, 201);
  });

  /** The Organizations the signed-in person is the Organizer of, oldest first. */
  routes.get("/api/orgs", (c) => {
    const email = signedInAs(c);
    if (!email) return c.json({ error: "Sign in first" }, 401);
    const rows = db.select().from(organizations).where(eq(organizations.organizerEmail, email)).orderBy(asc(organizations.createdAt), asc(sql`${organizations}.rowid`)).all();
    return c.json(rows.map((o) => orgView(o)));
  });

  routes.patch("/api/orgs/:orgId", async (c) => {
    const orgId = c.req.param("orgId");
    const email = signedInAs(c);
    if (!email) return c.json({ error: "Sign in first" }, 401);
    const body = await parseBody(c, orgEdit);
    if (!body.ok) return body.res;
    if (!orgTheme(orgId)) return c.json({ error: "No such Organization" }, 404);
    if (!organizes(orgId, email)) return c.json({ error: "Only its Organizer can change an Organization" }, 403);
    if (Object.keys(body.data).length > 0) db.update(organizations).set(body.data).where(eq(organizations.id, orgId)).run();
    orgChanged(orgId);
    return c.json(orgView(orgTheme(orgId)!));
  });

  /** The Organizer deletes their Organization. Games that used its look keep going, in their own or the app's colors. */
  routes.delete("/api/orgs/:orgId", (c) => {
    const orgId = c.req.param("orgId");
    const email = signedInAs(c);
    if (!email) return c.json({ error: "Sign in first" }, 401);
    if (!orgTheme(orgId)) return c.json({ error: "No such Organization" }, 404);
    if (!organizes(orgId, email)) return c.json({ error: "Only its Organizer can delete an Organization" }, 403);
    stats.orgDeleted(orgId);
    db.transaction((tx) => {
      tx.update(games).set({ orgId: null }).where(eq(games.orgId, orgId)).run();
      tx.delete(organizations).where(eq(organizations.id, orgId)).run();
    });
    for (const kind of ["logo", "background"] as const) themeImages.remove(`org-${orgId}`, kind);
    store.orgChanged(orgId);
    return c.body(null, 204);
  });

  routes.get("/api/orgs/:orgId/:kind", (c) => {
    const { orgId, kind } = c.req.param();
    if (!isThemeImage(kind)) return c.json({ error: "Not found" }, 404);
    return themeImage(c, `org-${orgId}`, kind, orgTheme(orgId)?.[kind]);
  });

  // The Organizer sets (PUT) or removes (DELETE) the Organization's logo or background.
  for (const method of ["put", "delete"] as const) {
    routes.on(method.toUpperCase(), "/api/orgs/:orgId/:kind", photoSizeLimit, async (c) => {
      const { orgId, kind } = c.req.param();
      const email = signedInAs(c);
      if (!email) return c.json({ error: "Sign in first" }, 401);
      if (!isThemeImage(kind) || !orgTheme(orgId)) return c.json({ error: "Not found" }, 404);
      if (!organizes(orgId, email)) return c.json({ error: "Only its Organizer can change an Organization" }, 403);
      const changed = await changeThemeImage(c, method, `org-${orgId}`, kind);
      if (changed instanceof Response) return changed;
      db.update(organizations).set({ [kind]: changed.version }).where(eq(organizations.id, orgId)).run();
      orgChanged(orgId);
      return c.json(orgView(orgTheme(orgId)!));
    });
  }

  return routes;
}
