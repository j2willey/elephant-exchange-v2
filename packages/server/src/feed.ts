import { randomBytes } from "node:crypto";
import { gifts, phase, roster } from "@elephant/rules";
import { and, asc, desc, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import { postReactions, posts, type Db, type Tx } from "./db.js";
import type { GameStore } from "./game-store.js";
import type { photoStore } from "./photos.js";
import { REACTIONS } from "./schemas.js";

/**
 * Why the Feed said no. The routes turn the code into an HTTP status; `message` is said to the person as is.
 * - Paused, Muted: posting is switched off for the Game, or for this person.
 * - TooSoon: past the Feed limit; `wait` seconds until they may.
 * - Invalid: something asked for doesn't fit (no such Gift, a Post that can't be replied to).
 * - NotFound: no such Post, or not one this person may see.
 * - NotYours: only its poster or the Staff may.
 * - NotHolder: only the Gift's holder may.
 * - GameOver: Pitches can't change once the Game has ended.
 * - Fixed: that can't change (a Pitch part stays with its Gift).
 */
export type Refusal = {
  refused: "Paused" | "Muted" | "TooSoon" | "Invalid" | "NotFound" | "NotYours" | "NotHolder" | "GameOver" | "Fixed";
  message: string;
  wait?: number;
};
const refuse = (refused: Refusal["refused"], message: string, more: { wait?: number } = {}): Refusal => ({ refused, message, ...more });
export const isRefusal = (r: unknown): r is Refusal => typeof r === "object" && r !== null && "refused" in r;

/** A Photo ready to keep: the full and the small version, and its size. */
export interface ReadyPhoto {
  data: Buffer;
  small?: Buffer | undefined;
  width: number;
  height: number;
}

/** Who is looking at, or acting on, a Game's Feed. `staff` is the Host or a Co-host. */
export interface Viewer {
  email: string | undefined;
  staff: boolean;
}

export type PostRow = typeof posts.$inferSelect;

/** Someone writing a Pitch: signed in, and the Player they are in this Game, if any. */
export type PitchViewer = Viewer & { email: string; playerId: string | undefined };

/** Where a Post's Photo can be fetched, and its size; null when it has none. */
export function photoOf(gameId: string, p: Pick<PostRow, "id" | "photoWidth" | "photoHeight">) {
  return p.photoWidth && p.photoHeight
    ? { url: `/api/games/${gameId}/posts/${p.id}/photo.jpg`, smallUrl: `/api/games/${gameId}/posts/${p.id}/photo-small.jpg`, width: p.photoWidth, height: p.photoHeight }
    : null;
}

/** The Feed's one visibility rule: everyone sees visible Posts; a poster sees their own; Staff see them all. */
export function canSee(viewer: Viewer, p: Pick<PostRow, "status" | "email">): boolean {
  return viewer.staff || p.status === "visible" || (viewer.email !== undefined && p.email === viewer.email);
}

type Emoji = (typeof REACTIONS)[number];
type Reaction = { emoji: Emoji; count: number; mine: boolean };
type Quote = { id: string; author: string; text: string; photo: ReturnType<typeof photoOf> } | { id: string; removed: true };

/** A Post as a viewer gets it from `list`. */
export interface FeedEntry {
  id: string;
  author: string;
  giftId: string | null;
  text: string;
  photo: ReturnType<typeof photoOf>;
  status: PostRow["status"];
  createdAt: number;
  mine: boolean;
  reactions: Reaction[];
  replyTo: Quote | null;
  replies: number;
  pitchFor: string | null;
  tagline: string | null;
  bumpedAt: number | null;
  authorMuted?: boolean;
  authorMutedSeconds?: number | null;
}

const quoteOf = (gameId: string, o: PostRow): Quote => ({ id: o.id, author: o.author, text: o.text, photo: photoOf(gameId, o) });

function entryOf(gameId: string, p: PostRow, email: string | undefined, reactions: Reaction[], replyTo: Quote | null, replies: number): FeedEntry {
  return {
    id: p.id,
    author: p.author,
    giftId: p.giftId,
    text: p.text,
    photo: photoOf(gameId, p),
    status: p.status,
    createdAt: p.createdAt.getTime(),
    mine: p.email === email,
    reactions,
    replyTo,
    replies,
    // A part of its Gift's Pitch: whose part it is, its headline, and when it was last sent again.
    pitchFor: p.pitchFor,
    tagline: p.tagline,
    bumpedAt: p.bumpedAt?.getTime() ?? null,
  };
}

/**
 * A Game's Feed read from the database, with what every viewer shares worked out once per change: each Post's
 * Reaction counts (in the order they're offered), who reacted with what, the visible Posts and their quotes, each
 * Post's count of replies everyone sees, and the whole list as a watcher who isn't signed in sees it.
 */
interface Shared {
  rows: PostRow[];
  reactionTotals: Map<string, { emoji: Emoji; count: number }[]>;
  /** Per email, their Reactions as `${postId}\n${emoji}`. */
  reactionsByEmail: Map<string, Set<string>>;
  /** Per Post, who reacted to it. */
  reactedPosts: Map<string, Set<string>>;
  visibleById: Map<string, PostRow>;
  visibleQuotes: Map<string, Quote>;
  visibleReplies: Map<string, number>;
  /** Whoever has a Post that isn't visible (Pending or Hidden): they see more than everyone does. */
  unseenBy: Set<string>;
  publicList: FeedEntry[];
}

function share(gameId: string, rows: PostRow[], reactions: (typeof postReactions.$inferSelect)[]): Shared {
  const counts = new Map<string, Map<string, number>>();
  const reactionsByEmail = new Map<string, Set<string>>();
  const reactedPosts = new Map<string, Set<string>>();
  for (const r of reactions) {
    const tally = counts.get(r.postId) ?? new Map<string, number>();
    tally.set(r.emoji, (tally.get(r.emoji) ?? 0) + 1);
    counts.set(r.postId, tally);
    const mine = reactionsByEmail.get(r.email) ?? new Set<string>();
    mine.add(`${r.postId}\n${r.emoji}`);
    reactionsByEmail.set(r.email, mine);
    const who = reactedPosts.get(r.postId) ?? new Set<string>();
    who.add(r.email);
    reactedPosts.set(r.postId, who);
  }
  const reactionTotals = new Map<string, { emoji: Emoji; count: number }[]>();
  for (const [postId, tally] of counts)
    reactionTotals.set(
      postId,
      REACTIONS.flatMap((emoji) => {
        const count = tally.get(emoji);
        return count ? [{ emoji, count }] : [];
      }),
    );

  const visibleRows = rows.filter((p) => p.status === "visible");
  const visibleById = new Map(visibleRows.map((p) => [p.id, p]));
  const visibleQuotes = new Map(visibleRows.map((p) => [p.id, quoteOf(gameId, p)]));
  const visibleReplies = new Map<string, number>();
  for (const p of visibleRows) if (p.replyTo) visibleReplies.set(p.replyTo, (visibleReplies.get(p.replyTo) ?? 0) + 1);
  const unseenBy = new Set(rows.filter((p) => p.status !== "visible").map((p) => p.email));

  const publicReactions = (postId: string): Reaction[] => (reactionTotals.get(postId) ?? []).map((t) => ({ ...t, mine: false }));
  const publicList = visibleRows.map((p) =>
    entryOf(gameId, p, undefined, publicReactions(p.id), p.replyTo ? (visibleQuotes.get(p.replyTo) ?? { id: p.replyTo, removed: true as const }) : null, visibleReplies.get(p.id) ?? 0),
  );
  return { rows, reactionTotals, reactionsByEmail, reactedPosts, visibleById, visibleQuotes, visibleReplies, unseenBy, publicList };
}

/**
 * A Game's Feed: its Posts (replies and Pitch parts among them) and Reactions, as each viewer may see them.
 *
 * Read from the database once and shared by every screen asking, until the Feed changes. Every change goes through
 * `changed`, which drops that copy and tells the screens watching (`signal`): at most one signal every `signalMs`
 * per Game, the first at once and the rest gathered into one at the end. Each screen then asks again, since each may
 * see different Posts.
 */
export function createFeed(deps: {
  db: Db;
  now: () => Date;
  /** Where Game facts come from: Moderation, the Feed limits, the Gifts. */
  store: GameStore;
  photos: ReturnType<typeof photoStore>;
  /** Who the Staff have muted (People's). */
  muted: { isMuted: (gameId: string, email: string) => boolean; mutedIn: (gameId: string) => ReadonlyMap<string, number | null> };
  signal: (gameId: string) => void;
  signalMs: number;
}) {
  const { db, now, store, photos, signal, signalMs } = deps;
  const feeds = new Map<string, Shared>();
  /** Games whose signal waits out signalMs, and whether the Feed changed again meanwhile. */
  const waits = new Map<string, { again: boolean; timer: ReturnType<typeof setTimeout> }>();

  function feedOf(id: string): Shared {
    let feed = feeds.get(id);
    if (!feed) {
      feed = share(
        id,
        db
          .select()
          .from(posts)
          .where(eq(posts.gameId, id))
          // A Pitch sent again goes back to the top.
          .orderBy(desc(sql`coalesce(${posts.bumpedAt}, ${posts.createdAt})`), desc(sql`${posts}.rowid`))
          .all(),
        db.select().from(postReactions).where(eq(postReactions.gameId, id)).all(),
      );
      feeds.set(id, feed);
    }
    return feed;
  }

  /** After any change to a Game's Posts or Reactions: drops the shared copy and tells the screens. */
  function changed(id: string) {
    feeds.delete(id);
    if (signalMs <= 0) return signal(id);
    const waiting = waits.get(id);
    if (waiting) {
      waiting.again = true;
      return;
    }
    signal(id);
    const wait = {
      again: false,
      timer: setTimeout(function endOfWait() {
        if (!wait.again) {
          waits.delete(id);
          return;
        }
        wait.again = false;
        signal(id);
        wait.timer = setTimeout(endOfWait, signalMs);
      }, signalMs),
    };
    waits.set(id, wait);
  }

  /**
   * The Feed as this viewer may see it, newest (or most recently pitched again) first. Built from the shared copy:
   * a watcher who isn't signed in gets its ready-made list as is, and a guest with nothing Pending or Hidden of
   * their own gets it with only their own Posts and Reactions marked. Anyone else (the Staff, a guest with a Post
   * that waits or was hidden) has their own Posts and quotes worked out.
   */
  function list(id: string, viewer: Viewer): FeedEntry[] {
    const { email, staff } = viewer;
    const feed = feedOf(id);
    if (!staff && email === undefined) return feed.publicList;
    const mineReacted = email === undefined ? undefined : feed.reactionsByEmail.get(email);
    const reactionsOf = (postId: string): Reaction[] =>
      (feed.reactionTotals.get(postId) ?? []).map((t) => ({ emoji: t.emoji, count: t.count, mine: mineReacted?.has(`${postId}\n${t.emoji}`) ?? false }));

    if (!staff && !feed.unseenBy.has(email!)) {
      // Only visible Posts, so the shared quotes and reply counts hold; only this guest's own marks differ.
      return feed.publicList.map((entry) => {
        const mine = feed.visibleById.get(entry.id)!.email === email;
        const reacted = mineReacted !== undefined && entry.reactions.length > 0 && feed.reactedPosts.get(entry.id)?.has(email!);
        return mine || reacted ? { ...entry, mine, reactions: reacted ? reactionsOf(entry.id) : entry.reactions } : entry;
      });
    }

    const rows = feed.rows.filter((p) => canSee(viewer, p));
    // A reply quotes the Post it answers, if this viewer may see that Post; otherwise it's shown as removed.
    const seenById = new Map(rows.map((p) => [p.id, p]));
    const mutedPeople = staff ? deps.muted.mutedIn(id) : new Map<string, number | null>();
    const quote = (replyTo: string | null): Quote | null => {
      if (!replyTo) return null;
      const visible = feed.visibleQuotes.get(replyTo);
      if (visible) return visible;
      const o = seenById.get(replyTo);
      return o ? quoteOf(id, o) : { id: replyTo, removed: true as const };
    };
    return rows.map((p) => ({
      ...entryOf(id, p, email, reactionsOf(p.id), quote(p.replyTo), feed.visibleReplies.get(p.id) ?? 0),
      // For the Host and Co-hosts: whether its poster is muted, so they can unmute from here, and for a mute for a
      // while, the seconds left (null: until unmuted).
      ...(staff ? { authorMuted: mutedPeople.has(p.email), authorMutedSeconds: mutedPeople.get(p.email) ?? null } : {}),
    }));
  }

  const isMuted = (id: string, email: string) => deps.muted.isMuted(id, email);

  /**
   * Seconds this person must still wait before posting again (0: they may post now): at most the Game's Posts a
   * minute, so a few quick replies are fine but nobody floods the Feed. The Staff are never held back.
   */
  function tooSoon(id: string, viewer: Viewer, postsPerMinute: number): number {
    if (postsPerMinute === 0 || viewer.staff || !viewer.email) return 0;
    const minuteAgo = new Date(now().getTime() - 60_000);
    const recent = db
      .select({ at: posts.createdAt })
      .from(posts)
      .where(and(eq(posts.gameId, id), eq(posts.email, viewer.email), gt(posts.createdAt, minuteAgo)))
      .orderBy(desc(posts.createdAt))
      .all();
    if (recent.length < postsPerMinute) return 0;
    // Once the oldest of the last allowed few is a minute old, there's room again.
    const oldest = recent[postsPerMinute - 1]!.at.getTime();
    return Math.max(1, Math.ceil((oldest + 60_000 - now().getTime()) / 1000));
  }

  /**
   * Whether this person may post now (not while the Game's posting is Paused, nor when they're Muted, nor past the
   * Feed limit), about this Gift, in reply to this Post. Checked before any work on a Post (its name, its Photo);
   * `post` checks again.
   */
  function mayPost(id: string, viewer: Viewer & { email: string }, about: { giftId?: string | undefined; replyTo?: string | undefined } = {}): Refusal | null {
    const game = store.get(id)!;
    if (game.moderation === "paused") return refuse("Paused", "The Host has paused posting");
    if (isMuted(id, viewer.email)) return refuse("Muted", "The Host has paused your posting");
    const wait = tooSoon(id, viewer, game.postsPerMinute);
    if (wait > 0) return refuse("TooSoon", `Wait ${wait} seconds before posting again`, { wait });
    const { giftId, replyTo } = about;
    if (giftId !== undefined && !gifts(game.state).some((g) => g.id === giftId)) return refuse("Invalid", "No such Gift in this Game");
    if (
      replyTo !== undefined &&
      !db
        .select({ id: posts.id })
        .from(posts)
        .where(and(eq(posts.gameId, id), eq(posts.id, replyTo), eq(posts.status, "visible")))
        .get()
    )
      return refuse("Invalid", "That Post can't be replied to");
    return null;
  }

  /**
   * Puts a Post up, under `author` (the name the person goes by in this Game), about a Gift or as a reply if asked.
   * Under Approval it waits for the Staff, unless they wrote it. Returns its id.
   */
  function post(
    id: string,
    viewer: Viewer & { email: string },
    input: { author: string; text: string; giftId?: string | undefined; replyTo?: string | undefined; photo?: ReadyPhoto | undefined },
  ): Refusal | { id: string } {
    const { author, text, giftId, replyTo, photo } = input;
    const no = mayPost(id, viewer, { giftId, replyTo });
    if (no) return no;
    const game = store.get(id)!;
    // Under Approval the Host and Co-hosts are the approvers: their own Posts go up at once.
    const status = game.moderation === "approval" && !viewer.staff ? "pending" : "visible";
    const postId = randomBytes(12).toString("base64url");
    if (photo) photos.save(id, postId, photo.data, photo.small);
    try {
      db.insert(posts)
        .values({
          id: postId,
          gameId: id,
          email: viewer.email,
          author,
          giftId: giftId ?? null,
          replyTo: replyTo ?? null,
          text,
          photoWidth: photo?.width ?? null,
          photoHeight: photo?.height ?? null,
          status,
          createdAt: now(),
        })
        .run();
    } catch (err) {
      if (photo) photos.remove(id, postId);
      throw err;
    }
    changed(id);
    return { id: postId };
  }

  /** Adds or takes back this person's Reaction to a visible Post. */
  function react(id: string, email: string, postId: string, emoji: (typeof REACTIONS)[number], on: boolean): Refusal | null {
    const target = db
      .select({ id: posts.id })
      .from(posts)
      .where(and(eq(posts.gameId, id), eq(posts.id, postId), eq(posts.status, "visible")))
      .get();
    if (!target) return refuse("NotFound", "Post not found");
    const done = on
      ? db.insert(postReactions).values({ gameId: id, postId, email, emoji }).onConflictDoNothing().run()
      : db
          .delete(postReactions)
          .where(and(eq(postReactions.postId, postId), eq(postReactions.email, email), eq(postReactions.emoji, emoji)))
          .run();
    if (done.changes > 0) changed(id);
    return null;
  }

  /**
   * The part of a Gift's Pitch a request is about, and whether this person may touch it: the holder their own part,
   * the Staff any part (for a guest without a phone), and not once the Game is over, Paused, or for someone Muted
   * (the Staff aside).
   */
  function pitchPart(id: string, viewer: PitchViewer, giftId: string, playerIdAsked: string | undefined) {
    const game = store.get(id)!;
    const gift = gifts(game.state).find((g) => g.id === giftId);
    if (!gift) return refuse("NotFound", "No such Gift in this Game");
    const playerId = playerIdAsked ?? viewer.playerId;
    if (!playerId) return refuse("NotHolder", "Only the Gift's holder writes its pitch");
    if (!viewer.staff && playerId !== viewer.playerId) return refuse("NotYours", "You can only write your own part");
    const part = db
      .select()
      .from(posts)
      .where(and(eq(posts.gameId, id), eq(posts.giftId, giftId), eq(posts.pitchFor, playerId)))
      .get();
    if (!viewer.staff) {
      if (phase(game.state) === "ended") return refuse("GameOver", "The Game is over");
      if (game.moderation === "paused") return refuse("Paused", "The Host has paused posting");
      if (isMuted(id, viewer.email)) return refuse("Muted", "The Host has paused your posting");
    }
    return { game, gift, playerId, part };
  }

  /** Whether this person may write this part of a Gift's Pitch now; checked before any work on its Photo. */
  function mayPitch(id: string, viewer: PitchViewer, giftId: string, playerIdAsked: string | undefined): Refusal | null {
    const found = pitchPart(id, viewer, giftId, playerIdAsked);
    if (isRefusal(found)) return found;
    // A new part only from the Gift's holder; an existing one may still be changed after the Gift moves on.
    if (!found.part && found.gift.holderId !== found.playerId) return refuse("NotHolder", "Only the Gift's holder writes its pitch");
    return null;
  }

  /**
   * Writes, changes or removes (nothing left: no tagline, words or Photo) a part of a Gift's Pitch. Changed words
   * wait again under Approval; a part the Staff hid stays hidden. Says whether a new part was written.
   */
  function writePitch(
    id: string,
    viewer: PitchViewer,
    giftId: string,
    input: { playerId?: string | undefined; tagline: string; text: string; removePhoto?: boolean | undefined; photo?: ReadyPhoto | undefined },
  ): Refusal | { created: boolean } {
    const no = mayPitch(id, viewer, giftId, input.playerId);
    if (no) return no;
    const { game, playerId, part } = pitchPart(id, viewer, giftId, input.playerId) as Exclude<ReturnType<typeof pitchPart>, Refusal>;
    const { tagline, text, removePhoto, photo } = input;
    const keepsPhoto = Boolean(photo) || (Boolean(part?.photoWidth) && !removePhoto);
    if (!tagline && !text && !keepsPhoto) {
      if (part) {
        db.delete(posts).where(eq(posts.id, part.id)).run();
        if (part.photoWidth) photos.remove(id, part.id);
        changed(id);
      }
      return { created: false };
    }
    const waits = !viewer.staff && game.moderation === "approval";
    const postId = part?.id ?? randomBytes(12).toString("base64url");
    if (photo) photos.save(id, postId, photo.data, photo.small);
    const pictured = photo ? { photoWidth: photo.width, photoHeight: photo.height } : removePhoto ? { photoWidth: null, photoHeight: null } : {};
    if (part) {
      const differs = part.text !== text || (part.tagline ?? "") !== tagline || photo !== undefined || (removePhoto && part.photoWidth !== null);
      if (differs) {
        const status = part.status === "hidden" ? "hidden" : waits ? "pending" : part.status;
        db.update(posts)
          .set({ text, tagline: tagline || null, status, ...pictured })
          .where(eq(posts.id, part.id))
          .run();
        if (removePhoto && !photo && part.photoWidth) photos.remove(id, part.id);
      }
    } else {
      db.insert(posts)
        .values({
          id: postId,
          gameId: id,
          email: viewer.email,
          author: roster(game.state).find((p) => p.id === playerId)!.name,
          giftId,
          pitchFor: playerId,
          tagline: tagline || null,
          text,
          photoWidth: photo?.width ?? null,
          photoHeight: photo?.height ?? null,
          status: waits ? "pending" : "visible",
          createdAt: now(),
        })
        .run();
    }
    changed(id);
    return { created: !part };
  }

  /**
   * "Pitch it again": the Gift's holder sends their part back to the top of the Feed. Not more often than the Game
   * allows, so nobody bombards the Feed; the Staff may do it any time, for any holder.
   */
  function pitchAgain(id: string, viewer: PitchViewer, giftId: string, playerIdAsked: string | undefined): Refusal | null {
    const found = pitchPart(id, viewer, giftId, playerIdAsked);
    if (isRefusal(found)) return found;
    const { game, gift, playerId, part } = found;
    if (!part || part.status !== "visible") return refuse("NotFound", "There's no pitch to send again");
    if (gift.holderId !== playerId) return refuse("NotHolder", "Only the Gift's holder pitches it again");
    const last = (part.bumpedAt ?? part.createdAt).getTime();
    const wait = viewer.staff ? 0 : Math.ceil((last + game.repitchMinutes * 60_000 - now().getTime()) / 1000);
    if (wait > 0) return refuse("TooSoon", `You can pitch it again in ${Math.ceil(wait / 60)} min`, { wait });
    db.update(posts).set({ bumpedAt: now() }).where(eq(posts.id, part.id)).run();
    changed(id);
    return null;
  }

  /**
   * The Staff approve a Pending Post or show a Hidden one again (the same: it becomes visible, and whatever was
   * hidden along with it comes back too), or hide one, with every visible reply under it if `thread`.
   */
  function setStatus(id: string, postId: string, status: "visible" | "hidden", thread = false): Refusal | null {
    const all = db.select({ id: posts.id, replyTo: posts.replyTo, status: posts.status }).from(posts).where(eq(posts.gameId, id)).all();
    if (!all.some((p) => p.id === postId)) return refuse("NotFound", "Post not found");
    db.transaction((tx) => {
      const at = and(eq(posts.gameId, id), eq(posts.id, postId));
      if (status === "visible") {
        tx.update(posts).set({ status: "visible", hiddenWith: null }).where(at).run();
        // Whatever was hidden along with it (its thread) comes back too; a reply hidden on its own stays hidden.
        tx.update(posts)
          .set({ status: "visible", hiddenWith: null })
          .where(and(eq(posts.gameId, id), eq(posts.hiddenWith, postId)))
          .run();
        return;
      }
      tx.update(posts).set({ status: "hidden" }).where(at).run();
      if (!thread) return;
      // Every visible reply under it, however deep, goes with it.
      const under = new Set([postId]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const p of all) if (p.replyTo && under.has(p.replyTo) && !under.has(p.id)) (under.add(p.id), (grew = true));
      }
      under.delete(postId);
      const replies = all.filter((p) => under.has(p.id) && p.status === "visible").map((p) => p.id);
      if (replies.length > 0)
        tx.update(posts)
          .set({ status: "hidden", hiddenWith: postId })
          .where(and(eq(posts.gameId, id), inArray(posts.id, replies)))
          .run();
    });
    changed(id);
    return null;
  }

  /**
   * Attaches a Post to a Gift after it was posted (a great photo whose poster didn't pick the Gift), or takes it off
   * (null). For its poster and the Staff; a Pitch part stays with its Gift.
   */
  function moveToGift(id: string, viewer: Viewer & { email: string }, postId: string, giftId: string | null): Refusal | null {
    const row = db
      .select({ email: posts.email, pitchFor: posts.pitchFor })
      .from(posts)
      .where(and(eq(posts.gameId, id), eq(posts.id, postId)))
      .get();
    if (!row) return refuse("NotFound", "Post not found");
    if (row.pitchFor !== null) return refuse("Fixed", "A pitch stays with its Gift");
    if (row.email !== viewer.email && !viewer.staff) return refuse("NotYours", "Only its poster, the Host and Co-hosts can change this Post");
    const game = store.get(id)!;
    if (giftId !== null && !gifts(game.state).some((g) => g.id === giftId)) return refuse("Invalid", "No such Gift in this Game");
    db.update(posts)
      .set({ giftId })
      .where(and(eq(posts.gameId, id), eq(posts.id, postId)))
      .run();
    changed(id);
    return null;
  }

  /**
   * The Staff mute whoever wrote a Post (they can't post or reply), hiding everything they posted if `hidePosts`,
   * or unmute them, which brings back what the mute hid and nothing hidden for another reason. The Muted flag is
   * People's: `setMuted` writes it, in the same transaction as the hiding. A mute for a while (People's too) ends by
   * itself and brings nothing back: the Host shows each hidden Post again if they want it back.
   */
  function mute(id: string, postId: string, muted: boolean, hidePosts: boolean, setMuted: (email: string, muted: boolean) => void): Refusal | null {
    const by = db
      .select({ email: posts.email })
      .from(posts)
      .where(and(eq(posts.gameId, id), eq(posts.id, postId)))
      .get();
    if (!by) return refuse("NotFound", "Post not found");
    const theirs = and(eq(posts.gameId, id), eq(posts.email, by.email));
    db.transaction((tx) => {
      setMuted(by.email, muted);
      if (muted && hidePosts)
        tx.update(posts)
          .set({ status: "hidden", hiddenWith: "mute" })
          .where(and(theirs, eq(posts.status, "visible")))
          .run();
      if (!muted)
        tx.update(posts)
          .set({ status: "visible", hiddenWith: null })
          .where(and(theirs, eq(posts.hiddenWith, "mute")))
          .run();
    });
    changed(id);
    return null;
  }

  /**
   * The Staff delete a Post for good (for something too bad to keep even hidden): its row, its Reactions and its
   * Photo's files. Its replies stay, quoting it as removed; a reply hidden along with it stays hidden, to be shown
   * again on its own.
   */
  function remove(id: string, postId: string): Refusal | null {
    const at = and(eq(posts.gameId, id), eq(posts.id, postId));
    const row = db.select({ photoWidth: posts.photoWidth }).from(posts).where(at).get();
    if (!row) return refuse("NotFound", "Post not found");
    db.transaction((tx) => {
      tx.delete(postReactions).where(and(eq(postReactions.gameId, id), eq(postReactions.postId, postId))).run();
      tx.update(posts)
        .set({ hiddenWith: null })
        .where(and(eq(posts.gameId, id), eq(posts.hiddenWith, postId)))
        .run();
      tx.delete(posts).where(at).run();
    });
    if (row.photoWidth) photos.remove(id, postId);
    changed(id);
    return null;
  }

  /** The Post behind a Photo address, if this viewer may see it and it has a Photo. */
  function photoFor(id: string, viewer: Viewer, postId: string): PostRow | undefined {
    const row = db.select().from(posts).where(and(eq(posts.gameId, id), eq(posts.id, postId))).get();
    return row && row.photoWidth && canSee(viewer, row) ? row : undefined;
  }

  /** Every visible Post with a Photo, oldest first: the Game's album. */
  const album = (id: string): PostRow[] =>
    db
      .select()
      .from(posts)
      .where(and(eq(posts.gameId, id), eq(posts.status, "visible"), isNotNull(posts.photoWidth)))
      .orderBy(asc(posts.createdAt), asc(sql`${posts}.rowid`))
      .all();

  /** Who wrote a Post in the Game (their email), if there's such a Post. */
  const posterOf = (id: string, postId: string): string | undefined =>
    db.select({ email: posts.email }).from(posts).where(and(eq(posts.gameId, id), eq(posts.id, postId))).get()?.email;

  /** Puts a person's new name on everything they posted, in the caller's transaction; the caller then says it `changed`. */
  const renameAuthor = (tx: Tx, id: string, email: string, name: string) =>
    void tx.update(posts).set({ author: name }).where(and(eq(posts.gameId, id), eq(posts.email, email))).run();

  /** Lets go of a Game's shared copy (the database keeps it). */
  const forget = (id: string) => void feeds.delete(id);

  return {
    list,
    mayPost,
    post,
    react,
    mayPitch,
    writePitch,
    pitchAgain,
    setStatus,
    moveToGift,
    mute,
    remove,
    photoFor,
    album,
    renameAuthor,
    posterOf,
    changed,
    forget,
    /** The Games with a shared copy in memory. */
    held: () => feeds.keys(),
    /** Stops any signal still waiting, as the server shuts down. */
    stop() {
      for (const { timer } of waits.values()) clearTimeout(timer);
      waits.clear();
    },
  };
}

export type Feed = ReturnType<typeof createFeed>;
