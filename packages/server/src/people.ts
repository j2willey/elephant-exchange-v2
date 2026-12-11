import { createHash, randomBytes } from "node:crypto";
import { nameKey, type Command } from "@elephant/rules";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { DEMO_ACTOR, type Role } from "./access.js";
import { gameHosts, gameNames, gamePlayers, gameVisitors, invitations, postReactions, posts, votes, type Db, type Tx } from "./db.js";
import type { PendingName, Person } from "./wire.js";

/** Why People said no: no such person (or Player) here, or a change that can't be made. */
export type PeopleRefusal = { refused: "NotFound" | "Invalid" | "AlreadyJoined" | "NameTaken"; message: string };
const refuse = (refused: PeopleRefusal["refused"], message: string): PeopleRefusal => ({ refused, message });

/** A stable, opaque name for a person in a Game, so the Co-hosts panel never needs their email. */
const personKey = (gameId: string, email: string) => createHash("sha256").update(`${gameId}\n${email}`).digest("base64url").slice(0, 16);
/** Enough of an email to tell two people of the same name apart: "te…@example.com". */
export const emailHint = (email: string) => {
  const at = email.lastIndexOf("@");
  return `${email.slice(0, Math.min(2, at))}…${email.slice(at)}`;
};

/** How to make a Name that clashes different: an initial for a first name, more of the last name otherwise. */
const tellApart = (typed: string) => (/\s/.test(typed.trim()) ? "use more of the last name" : `add a last initial, like ${typed.trim()} W.`);

/** What others see in place of a name that's waiting for approval. */
export const WAITING_PLAYER = "New player";
export const WAITING_GUEST = "Guest";

/** The name someone goes by in a Game (null until a Guest gives one), whether the Staff locked it, and one waiting. */
export interface MyName {
  name: string | null;
  locked: boolean;
  pending: string | null;
}

/** Who someone is in one Game, as kept in memory: the Staff with the Player each plays as, and who joined as which Player. */
interface GamePeople {
  /** The Host and Co-hosts, by email, with the Player the Host said they play as (null: not said). */
  staff: Map<string, { role: Role; playerId: string | null }>;
  /** Who joined (or was given a demo stand-in) as which Player, by email. */
  players: Map<string, string>;
}

/**
 * People in a Game: who someone is there (a Player, a Guest, a demo stand-in), and their role.
 *
 * Asked on nearly every request, so each Game's Staff and Players are kept in memory once read. Every write to
 * them goes through here and drops that Game's copy, which is read again on the next question: a write inside
 * someone else's transaction that's later rolled back can't leave the copy wrong.
 */
export function createPeople<G, Result = unknown>(deps: {
  db: Db;
  /** The Players on a Game's Roster. */
  rosterOf: (game: G) => readonly { id: string; name: string }[];
  /** The Game as it stands now (it must exist). */
  latest: (gameId: string) => G;
  /** Whether the Host has switched on Approve names. */
  approveNames: (game: G) => boolean;
  /**
   * Whether someone added to the Roster now must still confirm, on their own phone, that they brought their gift:
   * in a Game made for right now, or once check-in has opened. Before then, check-in asks them on the day.
   */
  confirmsNow: (game: G) => boolean;
  /** Logs a command for the Game, with `alsoWrite` in the same transaction (the Game store). */
  command: (gameId: string, cmd: Command, alsoWrite: (tx: Tx) => void) => Result;
  /** Puts a new name on everything this person posted (the Feed). */
  renameAuthor: (tx: Tx, gameId: string, email: string, name: string) => void;
  /** Tell the screens watching: the Feed changed; the Staff (or a waiting name) changed. */
  postsChanged: (gameId: string) => void;
  staffChanged: (gameId: string) => void;
  /** The time, for a mute that ends by itself. */
  now: () => Date;
}) {
  const { db, latest, approveNames, command, renameAuthor, postsChanged, staffChanged } = deps;
  const rosterIds = (game: G) => deps.rosterOf(game).map((p) => p.id);
  const known = new Map<string, GamePeople>();

  const staffQuery = db
    .select({ email: gameHosts.email, role: gameHosts.role, playerId: gameHosts.playerId })
    .from(gameHosts)
    .where(eq(gameHosts.gameId, sql.placeholder("gameId")))
    .prepare();
  const playersQuery = db
    .select({ email: gamePlayers.email, playerId: gamePlayers.playerId })
    .from(gamePlayers)
    .where(eq(gamePlayers.gameId, sql.placeholder("gameId")))
    .prepare();

  function of(gameId: string): GamePeople {
    let people = known.get(gameId);
    if (!people) {
      people = {
        staff: new Map(staffQuery.all({ gameId }).map((h) => [h.email, { role: h.role, playerId: h.playerId }])),
        players: new Map(playersQuery.all({ gameId }).map((p) => [p.email, p.playerId])),
      };
      known.set(gameId, people);
    }
    return people;
  }

  /** After any write to a Game's Staff or Players (also after a transaction that may have rolled back). */
  const changed = (gameId: string) => void known.delete(gameId);
  /** Runs a write, then drops the Game's copy whether it succeeded or not. */
  function writing<T>(gameId: string, write: () => T): T {
    try {
      changed(gameId);
      return write();
    } finally {
      changed(gameId);
    }
  }

  /** This person's role in the Game: the Host, a Co-host, or none. */
  const roleIn = (gameId: string, email: string): Role | undefined => of(gameId).staff.get(email)?.role;

  /** The Player this person signed up as (or a demo stand-in is), if they did and are still on the Roster. */
  function playerOf(gameId: string, email: string, game: G): string | undefined {
    const playerId = email.startsWith(DEMO_ACTOR) ? email.slice(DEMO_ACTOR.length) : of(gameId).players.get(email);
    return playerId !== undefined && rosterIds(game).includes(playerId) ? playerId : undefined;
  }

  /** The person behind a Player who signed up themselves (or a demo stand-in); none for a Player the Host typed in. */
  function emailOfPlayer(gameId: string, playerId: string): string | undefined {
    for (const [email, id] of of(gameId).players) if (id === playerId) return email;
    return undefined;
  }

  /** The Host and Co-hosts who play in the Game, and as which Player: the one the Host named, or the one they joined as. */
  function staffOf(gameId: string, game: G): { email: string; playerId: string; role: Role }[] {
    const inRoster = new Set(rosterIds(game));
    return [...of(gameId).staff].flatMap(([email, h]) => {
      const playerId = h.playerId ?? playerOf(gameId, email, game);
      return playerId && inRoster.has(playerId) ? [{ email, playerId, role: h.role }] : [];
    });
  }

  /** The Staff, by email, with the Player the Host said each plays as. */
  const staff = (gameId: string): ReadonlyMap<string, { role: Role; playerId: string | null }> => of(gameId).staff;
  /** Emails of everyone who joined as (or stands in for) a Player. */
  const playerEmails = (gameId: string): string[] => [...of(gameId).players.keys()];

  /**
   * Makes someone a Co-host (switching it off again for a Co-host, never for the Host), and says which Player a
   * Host or Co-host plays as. Both or either.
   */
  const setStaff = (gameId: string, email: string, change: { cohost?: boolean | undefined; playsAs?: string | null | undefined }) =>
    writing(gameId, () =>
      db.transaction((tx) => {
        const role = of(gameId).staff.get(email)?.role;
        const at = and(eq(gameHosts.gameId, gameId), eq(gameHosts.email, email));
        if (change.cohost === true && !role) tx.insert(gameHosts).values({ gameId, email, role: "cohost" }).run();
        if (change.cohost === false && role === "cohost") tx.delete(gameHosts).where(at).run();
        if (change.playsAs !== undefined) tx.update(gameHosts).set({ playerId: change.playsAs }).where(at).run();
      }),
    );

  /** Says who is behind a Player (someone who joined, or a demo stand-in), in the transaction that adds the Player. */
  const linkPlayer = (tx: Tx, gameId: string, playerId: string, email: string) =>
    writing(gameId, () => {
      tx.delete(gamePlayers).where(and(eq(gamePlayers.gameId, gameId), eq(gamePlayers.email, email))).run();
      tx.insert(gamePlayers).values({ gameId, playerId, email }).run();
    });

  const nameQuery = db
    .select()
    .from(gameNames)
    .where(and(eq(gameNames.gameId, sql.placeholder("gameId")), eq(gameNames.email, sql.placeholder("email"))))
    .prepare();
  /** What's kept about this person's name in the Game: a Guest's name, one waiting, locked, Muted. */
  const nameRow = (gameId: string, email: string) => nameQuery.get({ gameId, email });

  const playerName = (game: G, playerId: string) => deps.rosterOf(game).find((p) => p.id === playerId)?.name;

  /**
   * Whether someone else in the Game already goes by this Name, as the ear hears it (`nameKey`): a Player on the
   * Roster, or a Guest by their name, the one waiting for approval or the one they asked to play under. Names must
   * differ, since the Host calls them out (Jim, 2026-12-11); the ids and emails behind them stay who people are.
   * `self` is who's being named, never a clash with themselves. `own`: they're naming themselves, so the words are
   * theirs, and a Player the Host typed in may be them.
   */
  function nameTaken(gameId: string, game: G, name: string, self: { email?: string | undefined; playerId?: string | undefined }, own = false): PeopleRefusal | null {
    const key = nameKey(name);
    if (!key) return null;
    const myPlayer = self.playerId ?? (self.email ? playerOf(gameId, self.email, game) : undefined);
    const myEmail = self.email ?? (self.playerId ? emailOfPlayer(gameId, self.playerId) : undefined);
    const waiting = nameKey(WAITING_PLAYER);
    const playing = deps.rosterOf(game).find((p) => p.id !== myPlayer && nameKey(p.name) === key && nameKey(p.name) !== waiting)?.name;
    if (playing !== undefined) {
      const message = own
        ? `There's already a ${playing} playing. If that's you, ask the Host to add your email. If not, ${tellApart(name)}.`
        : `There's already a ${playing} playing. To tell them apart, ${tellApart(name)}.`;
      return refuse("NameTaken", message.replace(/\.\.$/, "."));
    }
    const rows = db.select().from(gameNames).where(eq(gameNames.gameId, gameId)).all();
    for (const r of rows) {
      if (r.email === myEmail || r.email.startsWith(DEMO_ACTOR)) continue;
      const theirs = [r.name, r.pending, r.asksToPlay].find((n) => n && nameKey(n) === key);
      if (!theirs) continue;
      const message = own
        ? `Someone here already goes by ${theirs}. To tell you apart, ${tellApart(name)}.`
        : `There's already a ${theirs} in this Game, watching. If it's someone else, ${tellApart(name)}.`;
      return refuse("NameTaken", message.replace(/\.\.$/, "."));
    }
    return null;
  }

  /** The name someone goes by in a Game (a Player's Roster name, or a Guest's), and whether it's locked. */
  function nameIn(gameId: string, email: string, game: G): MyName {
    const playerId = playerOf(gameId, email, game);
    const row = nameRow(gameId, email);
    const name = playerId ? (playerName(game, playerId) ?? null) : (row?.name ?? null);
    return { name, locked: row?.locked ?? false, pending: row?.pending ?? null };
  }

  /** Under Approve names, whether a name this person picks for themselves waits for the Staff (theirs never do). */
  const needsApproval = (gameId: string, email: string, game: G): boolean => approveNames(game) && !roleIn(gameId, email);

  /** Puts the name someone asked for aside until the Staff approve it, and tells their screens. */
  function holdName(gameId: string, email: string, wants: string) {
    db.insert(gameNames)
      .values({ gameId, email, pending: wants })
      .onConflictDoUpdate({ target: [gameNames.gameId, gameNames.email], set: { pending: wants } })
      .run();
    staffChanged(gameId);
  }

  /**
   * Gives someone a new name everywhere: on the Roster if they're a Player, and on every Post they've made, so an
   * unkind name doesn't linger in the Feed. `locked` (set by the Staff) says whether its owner may change it again;
   * left out, it stays as it was. Any name they were waiting for is settled.
   */
  function rename(gameId: string, who: { email?: string; playerId?: string }, name: string, locked?: boolean, own = false): PeopleRefusal | null {
    const game = latest(gameId);
    const playerId = who.playerId ?? (who.email ? playerOf(gameId, who.email, game) : undefined);
    const email = who.email ?? (playerId ? emailOfPlayer(gameId, playerId) : undefined);
    const taken = nameTaken(gameId, game, name, { email, playerId }, own);
    if (taken) return taken;
    const write = (tx: Tx) => {
      if (!email) return;
      const guestName = playerId ? null : name;
      tx.insert(gameNames)
        .values({ gameId, email, name: guestName, locked: locked ?? false })
        .onConflictDoUpdate({ target: [gameNames.gameId, gameNames.email], set: { name: guestName, pending: null, ...(locked === undefined ? {} : { locked }) } })
        .run();
      // Someone in the waiting room is let in under their new name.
      tx.update(gameNames)
        .set({ asksToPlay: name })
        .where(and(eq(gameNames.gameId, gameId), eq(gameNames.email, email), isNotNull(gameNames.asksToPlay)))
        .run();
      renameAuthor(tx, gameId, email, name);
    };
    if (playerId) command(gameId, { type: "RenamePlayer", playerId, name }, write);
    else db.transaction(write);
    if (email) {
      postsChanged(gameId);
      staffChanged(gameId); // it may have settled a name that was waiting
    }
    return null;
  }

  /**
   * The name someone's Post goes up under: a Player's own; a Guest's name in this Game, which they give (or change)
   * by posting unless the Staff locked it. Under Approve names a new name waits, and they post as the old one (or
   * as "Guest") until it's approved. `settle` makes a new or changed name theirs (on earlier Posts too), once the
   * Post is going ahead. Undefined if a Guest gives no name and has none.
   */
  function nameToPostAs(gameId: string, email: string, asked: string | undefined): { author: string; settle: () => void } | PeopleRefusal | undefined {
    const game = latest(gameId);
    const playerId = playerOf(gameId, email, game);
    const saved = playerId ? undefined : nameRow(gameId, email);
    const fixed = saved?.locked && saved.name ? saved.name : undefined;
    const wants = playerId || fixed ? undefined : asked;
    if (wants !== undefined && wants !== saved?.name) {
      const taken = nameTaken(gameId, game, wants, { email }, true);
      if (taken) return taken;
    }
    const held = wants !== undefined && wants !== saved?.name && needsApproval(gameId, email, game);
    const waiting = saved?.name ?? WAITING_GUEST;
    const author = playerId
      ? playerName(game, playerId)!
      : (fixed ?? (held ? waiting : (wants ?? saved?.name ?? (saved?.pending ? waiting : undefined))));
    if (!author) return undefined;
    const settle = () => {
      if (held) {
        if (wants !== saved?.pending) holdName(gameId, email, wants);
      } else if (!playerId && author !== saved?.name && author !== WAITING_GUEST) rename(gameId, { email }, author, undefined, true);
    };
    return { author, settle };
  }

  /**
   * Someone changes their own name in the Game (a Player's or a Guest's): refused if the Staff locked it; under
   * Approve names it waits ("held"), otherwise it's theirs at once ("renamed").
   */
  function changeMyName(gameId: string, email: string, name: string): "locked" | "held" | "renamed" | PeopleRefusal {
    if (nameRow(gameId, email)?.locked) return "locked";
    const game = latest(gameId);
    if (needsApproval(gameId, email, game)) {
      const taken = nameTaken(gameId, game, name, { email }, true);
      if (taken) return taken;
      holdName(gameId, email, name);
      return "held";
    }
    return rename(gameId, { email }, name, undefined, true) ?? "renamed";
  }

  /** Everyone signed in whom the Game knows: its Hosts, those who joined, posted, reacted or voted, or just opened it. */
  function knownPeople(gameId: string): Set<string> {
    const emails = new Set<string>();
    for (const table of [gameHosts, gameVisitors, gameNames, gamePlayers, posts, postReactions, votes] as const)
      for (const r of db.selectDistinct({ email: table.email }).from(table).where(eq(table.gameId, gameId)).all()) emails.add(r.email);
    for (const e of emails) if (e.startsWith(DEMO_ACTOR)) emails.delete(e);
    return emails;
  }

  /**
   * For the Staff: who's watching, signed in but neither a Player nor running the Game (a Guest), by the name they
   * go by here, or null for someone who hasn't given one yet. By name; those with none go last.
   */
  function watchers(gameId: string, game: G): { key: string; name: string | null }[] {
    const roles = staff(gameId);
    return [...knownPeople(gameId)]
      .filter((who) => !roles.has(who) && !playerOf(gameId, who, game) && !nameRow(gameId, who)?.asksToPlay)
      .map((who) => {
        const posted = db
          .select({ author: posts.author })
          .from(posts)
          .where(and(eq(posts.gameId, gameId), eq(posts.email, who)))
          .orderBy(desc(posts.createdAt))
          .get()?.author;
        return { key: personKey(gameId, who), name: nameRow(gameId, who)?.name || posted || null };
      })
      .sort((a, b) => (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0) || (a.name ?? "").localeCompare(b.name ?? ""));
  }

  /** The email behind a person's key in the Game's Co-hosts panel, if there's such a person. */
  const byKey = (gameId: string, key: string): string | undefined => [...knownPeople(gameId)].find((e) => personKey(gameId, e) === key);

  /** Everyone the Game knows, for the Host's Co-hosts panel: by name where there is one, never by email. */
  function panel(gameId: string, game: G, viewerEmail: string): Person[] {
    const roles = staff(gameId);
    const list = [...knownPeople(gameId)].map((who): Person => {
      const playerId = roles.get(who)?.playerId ?? playerOf(gameId, who, game) ?? null;
      const posted = db
        .select({ author: posts.author })
        .from(posts)
        .where(and(eq(posts.gameId, gameId), eq(posts.email, who)))
        .orderBy(desc(posts.createdAt))
        .get()?.author;
      return {
        key: personKey(gameId, who),
        name: (playerId && playerName(game, playerId)) || nameRow(gameId, who)?.name || posted || null,
        hint: emailHint(who),
        playerId,
        role: roles.get(who)?.role ?? null,
        you: who === viewerEmail,
      };
    });
    // By name; those with none yet go last, by their email hint.
    return list.sort((a, b) => (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0) || (a.name ?? a.hint).localeCompare(b.name ?? b.hint));
  }

  /**
   * The Host switches someone's Co-host role on or off, or says which Player a Host or Co-host plays as (the Host
   * plays too, most often). The Host is always the Host, and only the Staff play as someone here.
   */
  function appoint(gameId: string, key: string, change: { cohost?: boolean | undefined; playsAs?: string | null | undefined }): PeopleRefusal | null {
    const who = byKey(gameId, key);
    if (!who) return refuse("NotFound", "Nobody like that in this Game");
    const { cohost, playsAs } = change;
    const role = roleIn(gameId, who);
    if (role === "host" && cohost === false) return refuse("Invalid", "The Host is always the Host");
    if (playsAs && !rosterIds(latest(gameId)).includes(playsAs)) return refuse("Invalid", "No such Player in this Game");
    const staffAfter = cohost ?? role !== undefined;
    if (playsAs !== undefined && !staffAfter) return refuse("Invalid", "Only a Host or Co-host plays as someone here");
    setStaff(gameId, who, { cohost, playsAs });
    staffChanged(gameId);
    return null;
  }

  /** Under Approve names: the names people asked for, waiting for the Staff, with what's shown meanwhile. */
  function pending(gameId: string, game: G): PendingName[] {
    return db
      .select()
      .from(gameNames)
      .where(and(eq(gameNames.gameId, gameId), isNotNull(gameNames.pending)))
      .all()
      .map((r) => {
        const playerId = playerOf(gameId, r.email, game) ?? null;
        const shown = playerId ? (playerName(game, playerId) ?? WAITING_PLAYER) : (r.name ?? WAITING_GUEST);
        return { key: personKey(gameId, r.email), shown, wants: r.pending!, playerId };
      });
  }

  /** The Staff approve the name someone asked for: it's theirs, everywhere. */
  function approve(gameId: string, key: string): PeopleRefusal | null {
    const row = db
      .select()
      .from(gameNames)
      .where(and(eq(gameNames.gameId, gameId), isNotNull(gameNames.pending)))
      .all()
      .find((r) => personKey(gameId, r.email) === key);
    if (!row?.pending) return refuse("NotFound", "That name isn't waiting any more");
    return rename(gameId, { email: row.email }, row.pending);
  }

  /** The Staff rename someone found by their key in the Co-hosts panel, and lock the name or not. */
  function renameByKey(gameId: string, key: string, name: string, locked?: boolean): PeopleRefusal | null {
    const who = byKey(gameId, key);
    if (!who) return refuse("NotFound", "No such person in this Game");
    return rename(gameId, { email: who }, name, locked);
  }

  /**
   * Someone adds themselves as a Player (in a Self sign-up Game): the same AddPlayer the Host's button sends, so the
   * rules are untouched. Under Approve names they play as "New player" until the Staff approve the name they gave.
   * A link left over from a Player the Host has since removed gives way to the new one.
   */
  function join(gameId: string, email: string, name: string): PeopleRefusal | { playerId: string; result: Result } {
    const game = latest(gameId);
    if (playerOf(gameId, email, game)) return refuse("AlreadyJoined", "You're already playing in this Game");
    const taken = nameTaken(gameId, game, name, { email }, true);
    if (taken) return taken;
    const playerId = randomBytes(12).toString("base64url");
    const held = needsApproval(gameId, email, game);
    try {
      const result = command(gameId, { type: "AddPlayer", playerId, name: held ? WAITING_PLAYER : name }, (tx) => {
        if (held)
          tx.insert(gameNames)
            .values({ gameId, email, pending: name })
            .onConflictDoUpdate({ target: [gameNames.gameId, gameNames.email], set: { pending: name } })
            .run();
        linkPlayer(tx, gameId, playerId, email);
      });
      if (held) staffChanged(gameId);
      return { playerId, result };
    } finally {
      changed(gameId); // in case the AddPlayer was refused after the link was written
    }
  }

  /**
   * Who must check in when check-in opens: everyone on the Roster who signed up ahead, so has an email (their own
   * sign-up, or the Host's guest list), but not the Host or a Co-host who plays, however they joined (they're running it,
   * so they're here).
   */
  function mustCheckIn(gameId: string, game: G): string[] {
    const staffPlayers = new Set(staffOf(gameId, game).map((s) => s.playerId));
    const onRoster = new Set(rosterIds(game));
    return [...of(gameId).players.values()].filter((playerId) => onRoster.has(playerId) && !staffPlayers.has(playerId));
  }

  /** A Player who signed up ahead checks in from their own phone: they brought their gift. */
  function checkInMe(gameId: string, email: string): PeopleRefusal | { result: Result } {
    const playerId = playerOf(gameId, email, latest(gameId));
    if (!playerId) return refuse("NotFound", "You're not a Player in this Game");
    return { result: command(gameId, { type: "ConfirmPlayer", playerId }, () => {}) };
  }

  /**
   * A Player who signed up ahead forgot their gift: they come off the Roster and are a Guest, by the same name, who
   * can still follow along and chat. Refused (by the rules) once they've played.
   */
  function forgotGift(gameId: string, email: string): PeopleRefusal | { result: Result } {
    const game = latest(gameId);
    const playerId = playerOf(gameId, email, game);
    if (!playerId) return refuse("NotFound", "You're not a Player in this Game");
    const name = playerName(game, playerId) ?? "Guest";
    try {
      const result = command(gameId, { type: "RemovePlayer", playerId }, (tx) => {
        tx.delete(gamePlayers).where(and(eq(gamePlayers.gameId, gameId), eq(gamePlayers.playerId, playerId))).run();
        tx.insert(gameNames)
          .values({ gameId, email, name })
          .onConflictDoUpdate({ target: [gameNames.gameId, gameNames.email], set: { name } })
          .run();
      });
      return { result };
    } finally {
      changed(gameId); // in case the rules refused after the link was taken off
    }
  }

  /**
   * The Host or a Co-host adds a Player with their email (a guest list), so whoever signs in with it is that Player,
   * by any route: the shared link, the QR code or a personal invitation (ADR 0007). The same AddPlayer as ever.
   * Good intentions aren't a gift on the table, so they confirm on their own phone that they brought it before they
   * can be drawn (Jim, 2026-12-09), unless `confirmed`: they said so already (asking to play), or they're Staff.
   */
  function addWithEmail(gameId: string, name: string, email: string, confirmed = false): PeopleRefusal | { playerId: string; result: Result } {
    const game = latest(gameId);
    const already = playerOf(gameId, email, game);
    if (already) return refuse("AlreadyJoined", `That email is already ${playerName(game, already) ?? "on the Roster"}'s`);
    const taken = nameTaken(gameId, game, name, { email });
    if (taken) return taken;
    const playerId = randomBytes(12).toString("base64url");
    const mustConfirm = !confirmed && !roleIn(gameId, email) && deps.confirmsNow(game);
    try {
      const add: Command = { type: "AddPlayer", playerId, name, ...(mustConfirm ? { confirmed: false } : {}) };
      const result = command(gameId, add, (tx) => linkPlayer(tx, gameId, playerId, email));
      return { playerId, result };
    } finally {
      changed(gameId); // in case the AddPlayer was refused after the link was written
    }
  }

  /**
   * The Host or a Co-host gives a Player on the Roster an email, changes it, or takes it off (null). Whoever has
   * it is that Player from then on; someone who had the old one is a Guest again. An email can be only one Player's.
   */
  function setPlayerEmail(gameId: string, playerId: string, email: string | null): PeopleRefusal | null {
    const game = latest(gameId);
    if (!rosterIds(game).includes(playerId)) return refuse("NotFound", "No such Player in this Game");
    if (email) {
      const other = playerOf(gameId, email, game);
      if (other && other !== playerId) return refuse("Invalid", `That email is already ${playerName(game, other) ?? "another Player"}'s`);
    }
    // Newly on the guest list: like a Player added with an email, they confirm their gift on their own phone before
    // they can be drawn (Jim, 2026-12-09). Refused by the rules, harmlessly, once they've been called.
    const mustConfirm = Boolean(email) && !emailOfPlayer(gameId, playerId) && !roleIn(gameId, email!) && deps.confirmsNow(game);
    const write = (tx: Tx) => {
      tx.delete(gamePlayers).where(and(eq(gamePlayers.gameId, gameId), eq(gamePlayers.playerId, playerId))).run();
      if (email) {
        tx.delete(gamePlayers).where(and(eq(gamePlayers.gameId, gameId), eq(gamePlayers.email, email))).run();
        tx.insert(gamePlayers).values({ gameId, playerId, email }).run();
      }
    };
    if (mustConfirm) {
      try {
        command(gameId, { type: "UnconfirmPlayer", playerId }, write);
      } finally {
        changed(gameId);
      }
      // Refused (already called)? Then the email still goes on, as before.
      if (emailOfPlayer(gameId, playerId) !== email) writing(gameId, () => db.transaction(write));
    } else writing(gameId, () => db.transaction(write));
    return null;
  }

  /**
   * For the Staff only: each Player on the Roster with an email, and whether that person has opened the Game while
   * signed in (joined) or not yet. Demo stand-ins aren't people, so they're left out.
   */
  function guestList(gameId: string, game: G): { playerId: string; email: string; joined: boolean; invitedAt: number | null }[] {
    const seen = new Set(db.select({ email: gameVisitors.email }).from(gameVisitors).where(eq(gameVisitors.gameId, gameId)).all().map((r) => r.email));
    const invited = new Map<string, number>();
    for (const r of db.select({ email: invitations.email, sentAt: invitations.sentAt }).from(invitations).where(eq(invitations.gameId, gameId)).all())
      invited.set(r.email, Math.max(invited.get(r.email) ?? 0, r.sentAt.getTime()));
    const onRoster = new Set(rosterIds(game));
    return [...of(gameId).players]
      .filter(([email, playerId]) => onRoster.has(playerId) && !email.startsWith(DEMO_ACTOR))
      .map(([email, playerId]) => ({ playerId, email, joined: seen.has(email), invitedAt: invited.get(email) ?? null }));
  }

  /**
   * In a Host-entered Game, a Guest who brought a gift asks to be added as a Player. Gives them this Guest name if
   * they have none yet (as posting would), and puts the request where the Staff see it.
   */
  function askToPlay(gameId: string, email: string, name: string): PeopleRefusal | null {
    const game = latest(gameId);
    if (playerOf(gameId, email, game)) return refuse("AlreadyJoined", "You're already playing in this Game");
    const taken = nameTaken(gameId, game, name, { email }, true);
    if (taken) return taken;
    const row = nameRow(gameId, email);
    if (!row?.name && !row?.pending) changeMyName(gameId, email, name);
    db.insert(gameNames)
      .values({ gameId, email, asksToPlay: name })
      .onConflictDoUpdate({ target: [gameNames.gameId, gameNames.email], set: { asksToPlay: name } })
      .run();
    return null;
  }

  /** They take back their request to play. */
  const stopAsking = (gameId: string, email: string) =>
    void db
      .update(gameNames)
      .set({ asksToPlay: null })
      .where(and(eq(gameNames.gameId, gameId), eq(gameNames.email, email)))
      .run();

  /**
   * For the Staff: who's asking to be added as a Player, by the name each gave (never their email), and why one
   * can't be let in under it yet: someone else goes by it (they rename them first).
   */
  function askingToPlay(gameId: string, game: G): { key: string; name: string; clash: string | null }[] {
    return db
      .select()
      .from(gameNames)
      .where(and(eq(gameNames.gameId, gameId), isNotNull(gameNames.asksToPlay)))
      .all()
      .filter((r) => !playerOf(gameId, r.email, game))
      .map((r) => ({ key: personKey(gameId, r.email), name: r.asksToPlay!, clash: nameTaken(gameId, game, r.asksToPlay!, { email: r.email })?.message ?? null }));
  }

  /**
   * The Host or a Co-host answers someone asking to play: adds them as a Player under the name they gave (as on the
   * guest list, so it's them from then on), or not. Either way the request is done.
   */
  function answerAsk(gameId: string, key: string, add: boolean): PeopleRefusal | { added: { playerId: string; result: Result } | null } {
    const row = db
      .select()
      .from(gameNames)
      .where(and(eq(gameNames.gameId, gameId), isNotNull(gameNames.asksToPlay)))
      .all()
      .find((r) => personKey(gameId, r.email) === key);
    if (!row) return refuse("NotFound", "Nobody is asking to play by that name");
    if (!add) {
      stopAsking(gameId, row.email);
      return { added: null };
    }
    const added = addWithEmail(gameId, row.asksToPlay!, row.email, true); // they said they brought a gift when asking
    // Someone else goes by that name: they stay in the waiting room until the Staff rename them.
    if ("refused" in added && added.refused === "NameTaken") return added;
    stopAsking(gameId, row.email);
    return "refused" in added ? { added: null } : { added };
  }

  /**
   * The Host or a Co-host lets everyone in the waiting room in at once, each as a Player under the name they gave.
   * Anyone whose name someone else goes by already (two Jims, or a Jim already playing) stays, by name, for the
   * Staff to rename and let in.
   */
  function answerAllAsks(gameId: string): { added: number; stayed: string[] } {
    let added = 0;
    const stayed: string[] = [];
    for (const { key, name } of askingToPlay(gameId, latest(gameId))) {
      const answered = answerAsk(gameId, key, true);
      if ("refused" in answered) {
        if (answered.refused === "NameTaken") stayed.push(name);
      } else if (answered.added) added++;
    }
    return { added, stayed };
  }

  /** A demo Player's stand-in email: "fay@example.com", or "fay2@example.com" when there's already a Fay. */
  function standInEmail(gameId: string, name: string): string {
    const base = name.toLowerCase().replace(/[^a-z0-9]/g, "") || "player";
    const taken = new Set(playerEmails(gameId));
    for (let n = 1; ; n++) {
      const email = `${base}${n === 1 ? "" : n}@example.com`;
      if (!taken.has(email)) return email;
    }
  }

  /** Whether a mute still holds: one for a while ends by itself. */
  const holds = (row: { muted: boolean; mutedUntil: Date | null } | undefined) =>
    Boolean(row?.muted) && (row!.mutedUntil === null || row!.mutedUntil.getTime() > deps.now().getTime());
  /**
   * Whether the Staff have muted this person (they can't post or reply in the Game), and for a mute for a while,
   * the seconds left; null seconds for a mute that lasts until they're unmuted.
   */
  function muteOf(gameId: string, email: string): { muted: boolean; seconds: number | null } {
    const row = nameRow(gameId, email);
    if (!holds(row)) return { muted: false, seconds: null };
    const until = row!.mutedUntil;
    return { muted: true, seconds: until === null ? null : Math.ceil((until.getTime() - deps.now().getTime()) / 1000) };
  }
  const isMuted = (gameId: string, email: string) => muteOf(gameId, email).muted;
  /** Everyone muted in the Game now, with the seconds left on each mute for a while (null: until unmuted). */
  const mutedIn = (gameId: string): Map<string, number | null> =>
    new Map(
      db
        .select({ email: gameNames.email, muted: gameNames.muted, mutedUntil: gameNames.mutedUntil })
        .from(gameNames)
        .where(and(eq(gameNames.gameId, gameId), eq(gameNames.muted, true)))
        .all()
        .filter(holds)
        .map((r) => [r.email, r.mutedUntil === null ? null : Math.ceil((r.mutedUntil.getTime() - deps.now().getTime()) / 1000)] as const),
    );
  /**
   * The Staff mute someone, until unmuted or for `minutes`, or unmute them (what it does to their Posts is the
   * Feed's). Muting again replaces the time.
   */
  const setMuted = (gameId: string, email: string, muted: boolean, minutes?: number) => {
    const mutedUntil = muted && minutes !== undefined ? new Date(deps.now().getTime() + minutes * 60_000) : null;
    db.insert(gameNames)
      .values({ gameId, email, muted, mutedUntil })
      .onConflictDoUpdate({ target: [gameNames.gameId, gameNames.email], set: { muted, mutedUntil } })
      .run();
  };

  return {
    join,
    mustCheckIn,
    checkInMe,
    forgotGift,
    addWithEmail,
    setPlayerEmail,
    askToPlay,
    stopAsking,
    askingToPlay,
    answerAsk,
    answerAllAsks,
    guestList,
    standInEmail,
    isMuted,
    muteOf,
    mutedIn,
    setMuted,
    panel,
    watchers,
    appoint,
    pending,
    approve,
    renameByKey,
    nameRow,
    nameIn,
    nameTaken,
    needsApproval,
    holdName,
    rename,
    nameToPostAs,
    changeMyName,
    roleIn,
    playerOf,
    emailOfPlayer,
    staffOf,
    staff,
    playerEmails,

    /** Makes this person the new Game's Host, in the transaction that creates it. */
    addHost: (tx: Tx, gameId: string, email: string) =>
      writing(gameId, () => tx.insert(gameHosts).values({ gameId, email, role: "host" }).run()),

    setStaff,

    /** The Host appoints a Co-host by email (who may not have opened the Game yet), playing as a Player or not. */
    addCohost: (gameId: string, email: string, playsAs: string | undefined) =>
      writing(gameId, () => {
        const row = { gameId, email, role: "cohost" as const, ...(playsAs ? { playerId: playsAs } : {}) };
        if (playsAs)
          db.insert(gameHosts)
            .values(row)
            .onConflictDoUpdate({ target: [gameHosts.gameId, gameHosts.email], set: { playerId: playsAs } })
            .run();
        else db.insert(gameHosts).values(row).onConflictDoNothing().run();
      }),

    /** The Host takes someone off the Co-hosts; the Host can't be removed this way. */
    removeCohost: (gameId: string, email: string) =>
      writing(gameId, () =>
        db
          .delete(gameHosts)
          .where(and(eq(gameHosts.gameId, gameId), eq(gameHosts.email, email), eq(gameHosts.role, "cohost")))
          .run(),
      ),

    linkPlayer,

    /** After a write elsewhere that may have touched a Game's Staff or Players (a transaction rolled back, a delete). */
    changed,
    /** Lets go of a Game's copy (the database keeps it). */
    forget: changed,
  };
}

export type People<G, Result = unknown> = ReturnType<typeof createPeople<G, Result>>;
