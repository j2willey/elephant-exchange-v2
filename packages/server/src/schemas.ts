import { z } from "zod";
import { FRONT_PAGE_SWITCHES } from "./front-page.js";
import type { Command, GameOptions, GameSettings } from "@elephant/rules";

/** What comes over the wire is checked here, so the rules module only ever sees well-formed input. */

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(100);
/** A Gift's detail beyond its name; blank means none. */
const description = z.string().trim().max(300);
const activeSlots = z.int().min(1).max(10);
const maxSteals = z.int().min(0).max(20);

export const gameSettings = z.strictObject({ activeSlots, maxSteals }) satisfies z.ZodType<GameSettings>;

export const rosterMode = z.enum(["host", "self"]);

const turnSeconds = z.int().min(0).max(600);
const moderation = z.enum(["open", "approval", "paused"]);

/** A whole set of options, as a Host saves it to start every Game with. */
export const gameOptions = z.strictObject({
  activeSlots,
  maxSteals,
  turnSeconds,
  rosterMode,
  approveNames: z.boolean(),
  moderation,
}) satisfies z.ZodType<GameOptions>;

export const createGameBody = z.object({
  name: name.default("Gift exchange"),
  rosterMode: rosterMode.default("host"),
  turnSeconds: turnSeconds.default(60),
  approveNames: z.boolean().default(false),
  moderation: moderation.default("open"),
  settings: gameSettings,
  /** Made for later, with the link sent ahead: check-in on the day, before the start. False: right now. */
  later: z.boolean().default(false),
  /** The Organization whose Theme it shows: one the Host is the Organizer of. */
  orgId: id.optional(),
  /** Made with "Try a demo game". */
  demo: z.boolean().default(false),
  /**
   * A demo someone started, for the statistics' Demos started: from Create demo game ("self"), or a guided tour's
   * first Game ("guided"; its Back and Restart make more, which don't say so).
   */
  demoStart: z.enum(["self", "guided"]).optional(),
  /**
   * How the Host chose the options, for the statistics: the recommended ones, their own this time ("customized"), or
   * their saved ones. `looked`: they opened the full list of options, whatever they chose.
   */
  start: z.enum(["recommended", "customized", "saved"]).optional(),
  looked: z.boolean().default(false),
  /** "Always start with these settings": true saves this Game's options as theirs; false stops using saved ones. */
  remember: z.boolean().optional(),
});

/** A Theme color: "#rrggbb" only (it goes into the page's styles), kept lowercase. Null clears it. */
const themeColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .transform((c) => c.toLowerCase())
  .nullable()
  .optional();

export const orgBody = z.object({ name });
export const orgEdit = z.object({ name: name.optional(), color: themeColor, page: themeColor });
export const gameOrgBody = z.object({ orgId: id.nullable() });
/** A Game's options besides its rules: each optional, so one can be changed at a time. */
export const gameOptionsEdit = z.object({
  name: name.optional(),
  tagline: z.string().trim().max(100).optional(),
  whenWhere: z.string().trim().max(120).optional(),
  /** Right now or later; only until check-in opens or the Game starts. */
  later: z.boolean().optional(),
  turnSeconds: turnSeconds.optional(),
  rosterMode: rosterMode.optional(),
  approveNames: z.boolean().optional(),
  postsPerMinute: z.int().min(0).max(60).optional(),
  repitchMinutes: z.int().min(0).max(120).optional(),
});

/** A party keyword as typed; what it may be is checked in keywords.ts, so the Host hears why. "" takes it away. */
export const gameKeywordBody = z.object({ keyword: z.string().trim().max(100) });

export const gameThemeEdit = z.object({ color: themeColor, page: themeColor });

export const timerBody = z.object({ playerId: id });

export const postBody = z.object({
  /** May be empty when there's a Photo; a Post needs one or the other. */
  text: z.string().trim().max(500).default(""),
  /** A Guest's name to show; a Player's own name is used instead. */
  name: name.optional(),
  giftId: id.optional(),
  /** The Post this one replies to: a visible one in the same Game. */
  replyTo: id.optional(),
});

export const moderationBody = z.object({ mode: moderation });
/**
 * The Reactions anyone can put on a Post, in the order they're shown. Friendly ones only, to keep the Feed in good
 * spirits. Each is its emoji, except the leg lamp, which has no emoji: the web app draws its own icon for it.
 */
export const REACTIONS = ["👍", "❤️", "😂", "🎉", "🔥", "😮", "⛄", "leg-lamp"] as const;
/** Puts a Reaction on a Post (`on`) or takes it back. */
export const reactionBody = z.object({ emoji: z.enum(REACTIONS), on: z.boolean() });
/** Hides a Post (with every reply under it, if `thread`) or shows it again (with whatever was hidden with it). */
export const postStatusBody = z.object({ status: z.enum(["visible", "hidden"]), thread: z.boolean().optional() });
/** Says which Gift a Post is about, after posting; null for none. */
/** A part of a Gift's Pitch: empty text removes it. `playerId`: whose part (a Host writing for a holder). */
export const pitchBody = z.object({
  tagline: z.string().trim().max(80).default(""),
  text: z.string().trim().max(500).default(""),
  playerId: id.optional(),
  /** Takes the part's Photo off. */
  removePhoto: z.boolean().default(false),
});
/** "Pitch it again": whose part (a Host may send any holder's). */
export const repitchBody = z.object({ playerId: id.optional() });
export const postGiftBody = z.object({ giftId: z.string().min(1).max(64).nullable() });
/**
 * Mutes or unmutes whoever wrote a Post; muting may hide all their Posts too, which unmuting brings back. `minutes`:
 * a mute for a while (up to a day), which ends by itself; without it, until they're unmuted.
 */
export const muteBody = z.object({
  postId: z.string().min(1).max(64),
  muted: z.boolean(),
  hidePosts: z.boolean().optional(),
  minutes: z.number().int().min(1).max(24 * 60).optional(),
});

export const joinBody = z.object({ name });
/** The Host or a Co-host renames someone, found by their Player or by one of their Posts, and locks the name or not. */
export const renameBody = z
  .object({ playerId: id.optional(), postId: id.optional(), key: id.optional(), name, locked: z.boolean() })
  .refine((b) => [b.playerId, b.postId, b.key].filter((x) => x !== undefined).length === 1, {
    message: "Say whose name: a playerId, a postId or a person's key",
  });
/** Approves the name someone asked for under Approve names; `key` is from the list of names waiting. */
export const approveNameBody = z.object({ key: id });
/** The Host's answer to someone asking to play: add them as a Player, or not. */
export const askAnswerBody = z.object({ key: id, add: z.boolean() });

/**
 * A page of this app to return to after signing in: a path on this site only. "//host" and "/\\host" are
 * refused because browsers read them as another site, which would let a link send people anywhere.
 */
const returnPath = z.string().max(200).regex(/^\/(?![/\\])[\x21-\x7e]*$/);

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** `ref`: where they came from (?ref= on the link they followed), kept for the statistics if it's a plain word. */
export const linkRequest = z.object({ email, next: returnPath.optional(), feedbackOk: z.boolean().default(false), ref: z.string().max(64).optional() });
/** What the browser says happened where the server sees no page load: it arrived with ?ref=, or moved to the demo. */
export const visitBody = z.object({ ref: z.string().max(64).optional(), demo: z.boolean().optional() });
/** A demo visitor's page, on what it saw since its last report (signals.ts): counts only. */
const tally = z.number().int().min(0).max(100_000);
export const signalsBody = z.object({
  webdriver: z.boolean().optional(),
  taps: tally,
  mouseTaps: tally,
  moves: tally,
  keys: tally,
  scrolls: tally,
  quickTaps: tally,
  seconds: tally,
});
export const excludeBody = z.object({ excluded: z.boolean() });
/** The features the browser reports itself (the server sees the rest); anything else sent is refused. */
export const featureBody = z.object({ feature: z.enum(["rosterPaste", "share"]) });
/** A Host's answer (stars, and maybe again and a comment) or a guest's (thumbs, and maybe a comment). */
export const answerBody = z.object({
  rating: z.number().int().min(1).max(5).optional(),
  again: z.enum(["yes", "maybe", "no"]).optional(),
  thumbs: z.enum(["up", "down"]).optional(),
  comment: z.string().max(1000).optional(),
  /** "You may quote this on the website", with the name to show beside it ("Ann R., office manager"). */
  quoteOk: z.boolean().optional(),
  quoteName: z.string().trim().max(80).optional(),
});
export const publishBody = z.object({ published: z.boolean() });
/** Jim switches something on the front page on or off. */
export const frontPageSwitchBody = z.object({ name: z.enum(FRONT_PAGE_SWITCHES), on: z.boolean() });
export const suggestionBody = z.object({ comment: z.string().trim().min(1).max(2000) });
/**
 * A message from the contact form, from anyone: the words, an optional address for a reply, and `website`, a field
 * people never see (only bots fill it in).
 */
export const contactBody = z.object({
  message: z.string().trim().min(1).max(2000),
  replyTo: z.union([z.literal(""), z.email().max(254)]).optional(),
  website: z.string().max(500).optional(),
});
export const feedbackBody = z.object({ ok: z.boolean() });
/** `confirmed`: opening a sign-in link again, they said it's their address (see auth.redeemLink). */
export const linkRedemption = z.object({ token: z.string().min(1).max(100), confirmed: z.boolean().optional() });
/** An off-season Host key, opened on another browser. */
export const hostKeyBody = z.object({ key: z.string().min(1).max(100) });
/** Emails personal invitations: to these Players, or to everyone on the guest list not in or invited yet. */
export const invitationsBody = z.object({ playerIds: z.array(id).min(1).max(200).optional() });
/** A Co-host by email; `playsAs` links them to a Player the Host typed in, who hasn't signed in yet. */
export const cohostBody = z.object({ email, playsAs: id.optional() });
/** A Player's email on the guest list; null takes it off. */
export const playerEmailBody = z.object({ email: email.nullable() });
/** A Player added from the guest list, with their email. */
export const guestBody = z.object({ name, email });
/** From the Co-hosts panel: switch someone's Co-host role on or off, and/or say which Player they play as. */
export const personBody = z
  .object({ cohost: z.boolean().optional(), playsAs: id.nullable().optional() })
  .refine((b) => b.cohost !== undefined || b.playsAs !== undefined, "Say what to change");

export const command = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("AddPlayer"), playerId: id, name }),
  z.strictObject({ type: z.literal("StartGame") }),
  // The Host or a Co-host checks a Player in (they're here with their gift, or have no phone).
  z.strictObject({ type: z.literal("ConfirmPlayer"), playerId: id }),
  // The name may be left empty, to keep up with a fast party: it's then "Ann's gift" (by who opened it) until someone names it.
  z.strictObject({ type: z.literal("OpenGift"), playerId: id, giftId: id, name: z.string().trim().max(100), description: description.exactOptional() }),
  // `fromPlayerId`: who the console showed holding it, so a Steal that crossed with another Host's is refused.
  z.strictObject({ type: z.literal("Steal"), playerId: id, giftId: id, fromPlayerId: id.exactOptional() }),
  z.strictObject({
    type: z.literal("ChangeSettings"),
    settings: z.strictObject({ activeSlots: activeSlots.exactOptional(), maxSteals: maxSteals.exactOptional() }),
  }),
  z.strictObject({ type: z.literal("Skip"), playerId: id }),
  // A Player who has to leave early goes next, ahead of the random Draw.
  z.strictObject({ type: z.literal("CallNext"), playerId: id }),
  z.strictObject({ type: z.literal("RemovePlayer"), playerId: id }),
  // Gone home before playing: held aside, never drawn, until brought back.
  z.strictObject({ type: z.literal("MarkGone"), playerId: id }),
  z.strictObject({ type: z.literal("BringBack"), playerId: id }),
  // `expect`: the Pick the console said Undo takes back, so an Undo that crossed with another Host's Pick is refused.
  z.strictObject({
    type: z.literal("Undo"),
    expect: z
      .discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("open"), playerId: id, giftId: id }),
        z.strictObject({ kind: z.literal("steal"), playerId: id, fromPlayerId: id, giftId: id }),
        z.strictObject({ kind: z.literal("takeReturned"), playerId: id, giftId: id }),
      ])
      .exactOptional(),
  }),
  z.strictObject({ type: z.literal("StartFinalRound"), finalists: z.int().min(0).max(200), leftoverGifts: z.int().min(0).max(200) }),
  z.strictObject({ type: z.literal("KeepGift"), playerId: id }),
  z.strictObject({ type: z.literal("TakeReturnedGift"), playerId: id, giftId: id }),
  z.strictObject({ type: z.literal("EndGame") }),
  z.strictObject({ type: z.literal("DescribeGift"), giftId: id, name, description }),
  // Two Players' Gifts recorded the wrong way round, corrected: with the holders the console showed.
  z.strictObject({ type: z.literal("SwapHolders"), giftId: id, holderId: id, otherGiftId: id, otherHolderId: id }),
]) satisfies z.ZodType<Command>;

/** A Player answers "Did you bring your gift today?" from their own phone: yes (checked in), or no (they'll watch). */
export const checkInBody = z.object({ playing: z.boolean() });

export const voteStatusBody = z.object({
  status: z.enum(["open", "closed"]),
  /** When closing with Gifts tied for most votes: the one the Host picks. */
  winner: id.optional(),
});
/** What the big screen shows. */
export const screenModeBody = z.object({ mode: z.enum(["gifts", "rules", "qr", "catalog", "highlights"]) });
export const voteDisplayBody = z.object({ display: z.enum(["live", "hidden", "parade"]) });
export const voteBody = z.object({ giftId: id });
