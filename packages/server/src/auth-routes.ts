import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie } from "hono/cookie";
import { SESSION_COOKIE } from "./access.js";
import { isOffSeasonHost, type createAuth, type LinkLimits, type Mailer } from "./auth.js";
import { users, type Db } from "./db.js";
import type { watchQuota } from "./email-quota.js";
import { parseBody } from "./http.js";
import { feedbackBody, gameOptions, linkRedemption, linkRequest } from "./schemas.js";
import { cleanRef, isVisitor, type createStats } from "./stats.js";
import type * as Wire from "./wire.js";
import { emailHint } from "./people.js";

/**
 * The routes about signing in and out: asking for a sign-in link and redeeming it, signing out, the session (who is
 * signed in), and the signed-in person's own settings (Jim's tip note, and whether it's OK to ask how it went).
 */
export function authRoutes(deps: {
  auth: ReturnType<typeof createAuth>;
  db: Db;
  mailer: Mailer;
  /** Counts every email sent, and hears when the app's own cap on sign-in links turns someone away. */
  quota: ReturnType<typeof watchQuota>;
  stats: ReturnType<typeof createStats>;
  baseUrl: string;
  linkLimits: LinkLimits;
  /** Who is asking: the signed-in person, or the made-up Player a demo page's sample phone is. */
  signedInAs: (c: Context) => string | undefined;
  isAdmin: (email: string | undefined) => boolean;
  /** Signs someone in on this browser: the session cookie, and the statistics' count of people. */
  startSession: (c: Context, sessionToken: string, email: string, ref?: string | null) => void;
  clientIp: (c: Context) => string;
  /** Off-season, sign-in links are for the admins alone (docs/off-season.md). */
  offSeason?: boolean;
}) {
  const { auth, db, mailer, quota, stats, baseUrl, linkLimits, signedInAs, isAdmin, startSession, clientIp, offSeason = false } = deps;
  const routes = new Hono();

  // Always 202, whether or not the address has been seen before, so this can't be used to find out who has an account.
  routes.post("/api/auth/link", async (c) => {
    const body = await parseBody(c, linkRequest);
    if (!body.ok) return body.res;
    // Off-season nothing is emailed: a link would never arrive, so say so (only an admin's goes to the log).
    if (offSeason && !isAdmin(body.data.email)) return c.json({ error: "offSeason" }, 403);
    const token = auth.issueLink(body.data.email, clientIp(c), body.data.feedbackOk, cleanRef(body.data.ref));
    if (!token) {
      if (auth.linksToday() >= linkLimits.perDay) {
        await quota.turnedAway(`the app's own cap of ${linkLimits.perDay} sign-in links a day (SIGNIN_LINKS_PER_DAY) was reached`);
      }
      return c.json({ error: "Too many sign-in links asked for; try again in a few minutes" }, 429);
    }
    // Someone who scanned a Game's QR code goes back to that Game once signed in.
    const next = body.data.next ? `&next=${encodeURIComponent(body.data.next)}` : "";
    // The link opens the web app's sign-in page, which redeems it with a POST. A GET that signed people in
    // would be used up by email scanners (such as Outlook Safe Links) that open every link to check it.
    try {
      await mailer.sendSignInLink(body.data.email, `${baseUrl}/sign-in?token=${token}${next}`);
    } catch (err) {
      // Such as Resend's daily limit. Say so, rather than leave someone waiting for an email that isn't coming.
      console.error("Couldn't send a sign-in link", err);
      return c.json({ error: "We couldn't send the email just now; please try again in a minute" }, 503);
    }
    stats.countToday("signInEmails");
    return c.body(null, 202);
  });

  routes.post("/api/auth/verify", async (c) => {
    const body = await parseBody(c, linkRedemption);
    if (!body.ok) return body.res;
    const session = auth.redeemLink(body.data.token, body.data.confirmed);
    if (!session) return c.json({ error: "This sign-in link has expired; ask for a new one" }, 401);
    // Opened before: whose it is, partly hidden, for them to say it's theirs (it may have been forwarded).
    if ("reopened" in session) return c.json({ reopened: true, hint: emailHint(session.reopened) }, 409);
    startSession(c, session.sessionToken, session.email, session.ref);
    return c.json({ email: session.email });
  });

  routes.get("/api/session", (c) => {
    const email = signedInAs(c);
    if (!email) return c.json({ error: "Not signed in" }, 401);
    const me = db
      .select({ feedbackOk: users.feedbackOk, tipNoteRead: users.tipNoteRead, myOptions: users.myOptions, alwaysMyOptions: users.alwaysMyOptions })
      .from(users)
      .where(eq(users.email, email))
      .get();
    const mine = me?.myOptions ? gameOptions.safeParse(JSON.parse(me.myOptions)) : null;
    return c.json({
      email,
      feedbackOk: me?.feedbackOk ?? false,
      tipNoteRead: me?.tipNoteRead ?? false,
      admin: isAdmin(email),
      // Trying the demo without signing in: demo Games only, until they sign in with their email.
      visitor: isVisitor(email),
      myOptions: mine?.success ? mine.data : null,
      alwaysMyOptions: Boolean(mine?.success && me?.alwaysMyOptions),
      liteHost: isOffSeasonHost(email),
    } satisfies Wire.Session);
  });

  /** They've read and considered Jim's tip note: New Game stops showing it. Never unset. */
  routes.post("/api/me/tip-note-read", (c) => {
    const email = signedInAs(c);
    if (!email) return c.json({ error: "Sign in first" }, 401);
    db.update(users).set({ tipNoteRead: true }).where(eq(users.email, email)).run();
    return c.body(null, 204);
  });

  /** Whether it's OK to email the signed-in person to ask how it went. */
  routes.post("/api/me/feedback", async (c) => {
    const email = signedInAs(c);
    if (!email) return c.json({ error: "Sign in first" }, 401);
    const body = await parseBody(c, feedbackBody);
    if (!body.ok) return body.res;
    db.update(users).set({ feedbackOk: body.data.ok }).where(eq(users.email, email)).run();
    return c.body(null, 204);
  });

  routes.post("/api/auth/sign-out", (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) auth.endSession(token);
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.body(null, 204);
  });

  return routes;
}
