import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, isNull, lte, sql, type SQL } from "drizzle-orm";
import { invitations, users, sessions, signInLinks, type Db } from "./db.js";
import { VISITOR_DAYS, VISITOR_DOMAIN } from "./stats.js";

/** Sends sign-in links. Resend in production; tests capture the links instead. */
export interface Mailer {
  sendSignInLink(email: string, url: string): Promise<void>;
  /** A Host's personal invitation to a Player on their guest list (ADR 0007). */
  sendInvitation?(email: string, invitation: Invitation): Promise<void>;
  /** Asks a Host, who said it's OK, how their Game went; without it, nobody is asked by email. */
  sendFeedbackRequest?(email: string, gameName: string, url: string): Promise<void>;
  /** Passes a message from the contact form to Jim (the admins); a reply goes straight to `replyTo`, if given. */
  sendContactMessage?(to: readonly string[], message: string, replyTo: string | undefined, from: string): Promise<void>;
  /** Tells Jim (the admins) something about the app itself, such as email volume nearing the plan's limit. */
  sendAlert?(to: readonly string[], subject: string, text: string): Promise<void>;
}

/** What a personal invitation says: the Game, as its Host wrote it, who it's for, and the link that signs them in. */
export interface Invitation {
  gameName: string;
  tagline: string;
  whenWhere: string;
  /** The Player's name on the Roster. */
  name: string;
  url: string;
}

/** Until there's a domain to send from, links are written to the server log. */
export const logMailer: Mailer = {
  async sendSignInLink(email, url) {
    console.log(`Sign-in link for ${email}: ${url}`);
  },
  async sendInvitation(email, invitation) {
    console.log(`Invitation for ${email} to ${invitation.gameName}: ${invitation.url}`);
  },
  async sendFeedbackRequest(email, gameName, url) {
    console.log(`Feedback request for ${email} about ${gameName}: ${url}`);
  },
  async sendContactMessage(to, message, replyTo, from) {
    console.log(`Contact message for ${to.join(", ")} from ${from} (reply to ${replyTo ?? "nobody"}): ${message}`);
  },
  async sendAlert(to, subject, text) {
    console.log(`Alert for ${to.join(", ")}: ${subject}\n${text}`);
  },
};

/**
 * The off-season mailer (OFF_SEASON=1): sends nothing at all. Sign-in links go to the log, so Jim (an admin) can still
 * sign in by reading his from it; invitations, feedback requests, contact messages and alerts don't exist, and every
 * caller already goes without when its method is missing. Elephant Exchange then uses none of the Resend account that
 * other apps share, whatever a visitor does (docs/off-season.md).
 */
export const offSeasonMailer: Mailer = {
  async sendSignInLink(email, url) {
    console.log(`Off-season, nothing emailed. Sign-in link for ${email}: ${url}`);
  },
};

/**
 * An off-season Host (docs/off-season.md) has no email: like a demo visitor, they're a stand-in user on a domain that
 * can't receive mail. Unlike a demo visitor, they may host a real Game, and they get a Host key: a link that signs
 * another browser in as the same Host, since there's no inbox to send one to.
 */
export const HOST_DOMAIN = "hosts.invalid";
export const isOffSeasonHost = (email: string | undefined) => email !== undefined && email.endsWith(`@${HOST_DOMAIN}`);

export const LINK_LIFETIME_MS = 15 * 60_000;
export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60_000;

/** How many sign-in links may be emailed. Every email costs quota, and links can be asked for any address. */
export interface LinkLimits {
  /** To one address in 15 minutes: stops anyone flooding someone's inbox. */
  perEmail: number;
  /** From one client IP in an hour. Generous: a whole party may share the venue's Wi-Fi. */
  perIp: number;
  /** In all, in 24 hours, invitations too: protects the email quota (Resend's free plan allows 100 a day). */
  perDay: number;
}

export const DEFAULT_LIMITS: LinkLimits = { perEmail: 3, perIp: 120, perDay: 100 };

const MINUTE = 60_000;

/** 32 random bytes: far beyond guessing. */
const newToken = () => randomBytes(32).toString("base64url");
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export function createAuth(db: Db, now: () => Date, limits: LinkLimits) {
  /** Asked on nearly every request, so prepared once. */
  const sessionByHash = db
    .select({ email: users.email })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sql.placeholder("hash")), gt(sessions.expiresAt, sql.placeholder("now"))))
    .prepare();
  /** Links asked for in the last `minutes` that match the condition. */
  const recent = (minutes: number, where?: SQL) =>
    db
      .select({ n: count() })
      .from(signInLinks)
      .where(and(gt(signInLinks.requestedAt, new Date(now().getTime() - minutes * MINUTE)), where))
      .get()!.n;

  /** Every email the app sent in the last day: sign-in links and invitations. */
  const emailedToday = () =>
    recent(24 * 60) +
    db
      .select({ n: count() })
      .from(invitations)
      .where(gt(invitations.sentAt, new Date(now().getTime() - 24 * 60 * MINUTE)))
      .get()!.n;

  /** Opens a session for this email, making them a user if they're new. */
  function openSession(email: string, at: Date, feedbackOk = false): { sessionToken: string; email: string } {
    db.insert(users).values({ id: newToken(), email, createdAt: at }).onConflictDoNothing().run();
    // A box left unticked on a later sign-in doesn't take back a yes; the home screen is where they change it.
    db.update(users)
      .set({ lastSignInAt: at, ...(feedbackOk ? { feedbackOk: true } : {}) })
      .where(eq(users.email, email))
      .run();
    const user = db.select().from(users).where(eq(users.email, email)).get()!;
    const sessionToken = newToken();
    db.insert(sessions)
      .values({ tokenHash: hash(sessionToken), userId: user.id, expiresAt: new Date(at.getTime() + SESSION_LIFETIME_MS) })
      .run();
    return { sessionToken, email: user.email };
  }

  return {
    /** How many more emails may go today (sign-in links and invitations share the quota). */
    emailsLeftToday: () => Math.max(0, limits.perDay - emailedToday()),

    /**
     * A personal invitation's token, replacing any unused one to the same person for this Game; undefined once
     * the day's emails are used up.
     */
    issueInvitation(gameId: string, email: string): string | undefined {
      if (emailedToday() >= limits.perDay) return undefined;
      db.delete(invitations)
        .where(and(eq(invitations.gameId, gameId), eq(invitations.email, email), isNull(invitations.usedAt)))
        .run();
      const token = newToken();
      db.insert(invitations).values({ tokenHash: hash(token), gameId, email, sentAt: now() }).run();
      return token;
    },

    /** Whose an invitation is, and for which Game, without using it; undefined if there's no such invitation. */
    invitationOf(token: string): { gameId: string; email: string } | undefined {
      return db.select({ gameId: invitations.gameId, email: invitations.email }).from(invitations).where(eq(invitations.tokenHash, hash(token))).get();
    },

    /** Takes back an invitation that couldn't be sent, so it doesn't count as sent. */
    withdrawInvitation(token: string): void {
      db.delete(invitations).where(eq(invitations.tokenHash, hash(token))).run();
    },

    /**
     * Opens a personal invitation. `allowed` says whether it may still sign its person in: "ok", "staff" (a Host or
     * Co-host, whose role needs a real sign-in) or "gone" (the Game ended, or they're no longer on its guest list).
     * Signs them in the first time only; used again, it says so, with whose it was, so they can be sent a sign-in link.
     */
    redeemInvitation(
      token: string,
      allowed: (gameId: string, email: string) => "ok" | "staff" | "gone",
    ): { signedIn: { sessionToken: string; email: string }; gameId: string } | { refused: "used" | "staff"; gameId: string; email: string } | undefined {
      const invitation = db.select().from(invitations).where(eq(invitations.tokenHash, hash(token))).get();
      if (!invitation) return undefined;
      const { gameId, email } = invitation;
      const may = allowed(gameId, email);
      if (may === "gone") return undefined;
      if (may === "staff") return { refused: "staff", gameId, email };
      const at = now();
      const used = db
        .update(invitations)
        .set({ usedAt: at })
        .where(and(eq(invitations.tokenHash, hash(token)), isNull(invitations.usedAt)))
        .returning()
        .get();
      if (!used) return { refused: "used", gameId, email };
      return { signedIn: openSession(email, at), gameId };
    },

    /**
     * Records a new sign-in link and returns its token, or undefined if a limit has been reached. `feedbackOk`:
     * they ticked "OK to email me for feedback", which takes effect once the link is used.
     */
    issueLink(email: string, clientIp: string, feedbackOk = false, ref: string | null = null): string | undefined {
      if (
        recent(15, eq(signInLinks.email, email)) >= limits.perEmail ||
        recent(60, eq(signInLinks.clientIp, clientIp)) >= limits.perIp ||
        emailedToday() >= limits.perDay
      ) {
        return undefined;
      }
      const token = newToken();
      const at = now();
      db.insert(signInLinks)
        .values({ tokenHash: hash(token), email, clientIp, feedbackOk, ref, requestedAt: at, expiresAt: new Date(at.getTime() + LINK_LIFETIME_MS) })
        .run();
      return token;
    },

    /** Sign-in links asked for in the last 24 hours, site-wide: what `perDay` limits. */
    linksToday(): number {
      return recent(24 * 60);
    },

    /**
     * Opens a session from a link; undefined if the link is unknown or expired. A link works as many times as it's
     * opened in its 15 minutes, not just once: at the first live game (2026-12-13) guests' links were "already used"
     * when they got to them, because a phone opens the same link more than once (the email app's own browser, then
     * Safari or Chrome; a reload; a link preview; a mail scanner that runs the page). `usedAt` is the first use.
     * Opened again, it signs in only once they've said the address is theirs (`confirmed`); until then it answers
     * `{ reopened: email }`, so someone a link was forwarded to is asked "is this you?" and can get their own (Jim,
     * 2026-12-14). It also means a scanner that runs the page never leaves the real person's open as the one that
     * counts: theirs is one tap more.
     */
    redeemLink(token: string, confirmed = false): { sessionToken: string; email: string; ref: string | null } | { reopened: string } | undefined {
      const at = now();
      const link = db
        .select()
        .from(signInLinks)
        .where(and(eq(signInLinks.tokenHash, hash(token)), gt(signInLinks.expiresAt, at)))
        .get();
      if (!link) return undefined;
      if (link.usedAt && !confirmed) return { reopened: link.email };
      if (!link.usedAt) db.update(signInLinks).set({ usedAt: at }).where(eq(signInLinks.tokenHash, link.tokenHash)).run();
      return { ...openSession(link.email, at, link.feedbackOk), ref: link.ref };
    },

    /**
     * A session for someone trying the demo without signing in: a stand-in user (see VISITOR_DOMAIN) that lasts
     * VISITOR_DAYS. No email is sent; the cookie is all they need.
     */
    startVisitor(): { sessionToken: string; email: string } {
      const at = now();
      const email = `visitor-${newToken().slice(0, 16).toLowerCase()}@${VISITOR_DOMAIN}`;
      const userId = newToken();
      db.insert(users).values({ id: userId, email, createdAt: at, lastSignInAt: at }).run();
      const sessionToken = newToken();
      db.insert(sessions)
        .values({ tokenHash: hash(sessionToken), userId, expiresAt: new Date(at.getTime() + VISITOR_DAYS * 24 * 60 * MINUTE) })
        .run();
      return { sessionToken, email };
    },

    /**
     * A session for an off-season Host (HOST_DOMAIN), and their Host key: a second session for the same stand-in user,
     * for the Host to keep, so another browser can be signed in as them (`openHostKey`). Both last SESSION_LIFETIME_MS.
     */
    startOffSeasonHost(): { sessionToken: string; hostKey: string; email: string } {
      const at = now();
      const email = `host-${newToken().slice(0, 16).toLowerCase()}@${HOST_DOMAIN}`;
      const userId = newToken();
      db.insert(users).values({ id: userId, email, createdAt: at, lastSignInAt: at }).run();
      const [sessionToken, hostKey] = [newToken(), newToken()];
      const expiresAt = new Date(at.getTime() + SESSION_LIFETIME_MS);
      db.insert(sessions).values({ tokenHash: hash(sessionToken), userId, expiresAt }).run();
      db.insert(sessions).values({ tokenHash: hash(hostKey), userId, expiresAt }).run();
      return { sessionToken, hostKey, email };
    },

    /**
     * Signs a browser in with an off-season Host's key: a new session for that Host, so signing out on one browser
     * leaves the key and the others working. Undefined if the key is unknown, expired, or not an off-season Host's.
     */
    openHostKey(hostKey: string): { sessionToken: string; email: string } | undefined {
      const at = now();
      const row = db
        .select({ userId: sessions.userId, email: users.email, expiresAt: sessions.expiresAt })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, hash(hostKey)), gt(sessions.expiresAt, at)))
        .get();
      if (!row || !isOffSeasonHost(row.email)) return undefined;
      const sessionToken = newToken();
      db.insert(sessions).values({ tokenHash: hash(sessionToken), userId: row.userId, expiresAt: row.expiresAt }).run();
      db.update(users).set({ lastSignInAt: at }).where(eq(users.id, row.userId)).run();
      return { sessionToken, email: row.email };
    },

    /** The signed-in person's email, or undefined for no session or an expired one. */
    sessionEmail(sessionToken: string | undefined): string | undefined {
      if (!sessionToken) return undefined;
      return sessionByHash.get({ hash: hash(sessionToken), now: now().getTime() })?.email;
    },

    endSession(sessionToken: string): void {
      db.delete(sessions).where(eq(sessions.tokenHash, hash(sessionToken))).run();
    },

    /**
     * Deletes sign-in links once the day-long limit no longer counts them (with the IP addresses they hold),
     * and sessions that have expired. Returns how many of each went.
     */
    sweep(): { links: number; sessions: number } {
      const at = now();
      const links = db
        .delete(signInLinks)
        .where(lte(signInLinks.requestedAt, new Date(at.getTime() - 24 * 60 * MINUTE)))
        .run().changes;
      const expired = db.delete(sessions).where(lte(sessions.expiresAt, at)).run().changes;
      return { links, sessions: expired };
    },
  };
}
