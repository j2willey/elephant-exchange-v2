import { reportSignals } from "./signals.js";
import type { Command, GameOptions, GameSettings, Phase, RuleErrorCode } from "@elephant/rules";
import { io } from "socket.io-client";
import type { AdminGame, AdminPerson, AdminVisitors, Emoji, FeedbackAsk, FeedbackSummary, FrontPage, FrontPageAdmin, StatsSummary, SystemReport, Testimonial, GameView, Moderation, MyGame, MyOrg, PendingName, Person, Post, RosterMode, ScreenMode, Session, Site, OffSeasonHost, SharedGame, StaffMember, GuestListEntry, Watcher, AskingToPlay, LeftPlayer, Theme, VoteDisplay } from "./wire";

export type {
  AdminGame,
  AdminVisitor,
  AdminVisitors,
  VisitorKind,
  AdminPerson,
  FeedbackAsk,
  FeedbackSummary,
  FrontPage,
  FrontPageAdmin,
  GameRecord,
  SwapCounter,
  RecordKind,
  ServerHealth,
  StatsInsights,
  StatsSummary,
  SystemReport,
  Testimonial,
  GameView,
  Moderation,
  MyGame,
  MyOrg,
  PendingName,
  AskingToPlay,
  LeftPlayer,
  Person,
  Post,
  Quote,
  RosterMode,
  ScreenMode,
  Session,
  SharedGame,
  StaffMember,
  GuestListEntry,
  Watcher,
  Theme,
  Viewer,
  VoteDisplay,
  VoteStatus,
} from "./wire";




export type ThemeImage = "logo" | "background";
/** A change to Theme colors: a color sets that part, null hands it back (to the Organization, or the app). */
/** The server turned a new Game away for now, to keep the parties under way smooth (see the overload guard). */
export class ServerBusy extends Error {
  /** @param overflowUrl Where the party can be started instead: an overflow server, if this one has one. */
  constructor(readonly overflowUrl?: string) {
    super("The server is too busy for a new Game right now");
  }
}

/** The link offered beside BUSY_MESSAGE when there's an overflow server. */
export const OVERFLOW_LINK = "You can start your party on our overflow server instead →";

/** An http(s) address, or undefined for anything else (so nothing like javascript: is ever followed). */
export function webAddress(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:" ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The ServerBusy a 503 answer stands for, with the overflow server it names, if a safe one. */
async function busyFrom(res: Response): Promise<ServerBusy> {
  const body = (await res.json().catch(() => null)) as { overflowUrl?: unknown } | null;
  return new ServerBusy(webAddress(body?.overflowUrl));
}

/** What a Host is told when their new Game is turned away for now. */
export const BUSY_MESSAGE =
  "Elephant Exchange is very busy right now with parties under way. Please try again in a few minutes; Games already running aren't affected.";

export type ColorChange = { color?: string | null; page?: string | null };




/** How a Host chose a new Game's options, for the statistics. */
export type StartChoice = "recommended" | "customized" | "saved";

export interface NewGameRequest {
  name?: string;
  orgId?: string | undefined;
  options: GameOptions;
  start?: StartChoice;
  /** They opened the full list of options. */
  looked?: boolean;
  /** "Always start with these settings", ticked (true) or not (false); left out when the list wasn't shown. */
  remember?: boolean;
  demo?: boolean;
  /** A demo someone started, for the statistics: Create demo game, or a guided tour's first Game. */
  demoStart?: "self" | "guided";
  /** Made for later, with the link sent ahead: check-in on the day before the start. */
  later?: boolean;
}


export type FeedbackAnswer = {
  rating?: number;
  again?: "yes" | "maybe" | "no";
  thumbs?: "up" | "down";
  comment?: string;
  /** "You may quote this on the website", under this name. */
  quoteOk?: boolean;
  quoteName?: string;
};









/**
 * The name a screen reader says for each Reaction anyone can put on a Post, keyed by what the server knows it by
 * (the server's list): the emoji itself, or for the leg lamp (which has none) a name the app draws an icon for.
 * Every Reaction the server offers needs one here, or this won't compile; they're in the server's order (a test
 * checks), which is the order they're shown.
 */
const REACTION_NAMES: Record<Emoji, string> = {
  "👍": "Like",
  "❤️": "Love",
  "😂": "Funny",
  "🎉": "Hooray",
  "🔥": "Fire",
  "😮": "Wow",
  "⛄": "Snowman",
  "leg-lamp": "Leg lamp",
};
/** The Reactions, in the order they're shown, each with the name a screen reader says. */
export const REACTIONS = (Object.keys(REACTION_NAMES) as Emoji[]).map((emoji) => ({ emoji, name: REACTION_NAMES[emoji] }));
export type { Emoji };




/** Whose name the Host or a Co-host is changing: a Player, whoever wrote a Post, or someone whose name is waiting. */
export type RenameWho = { playerId: string } | { postId: string } | { key: string };




/**
 * A page of this app to come back to after signing in. Paths only: "//host" and "/\\host" would take a
 * browser to another site. The server checks the same.
 */
export const isReturnPath = (path: string) => /^\/(?![/\\])[\x21-\x7e]*$/.test(path) && path.length <= 200;


export type CommandResult =
  | { ok: true; game: SharedGame }
  | { ok: false; code: RuleErrorCode | "CheckInFirst" | "YourTurn" | "NameTaken" | "Forbidden" | "Failed" | "Unreachable"; message: string };

/**
 * How long a Host's change may wait for the server before it's called not saved. A phone hotspot that drops can
 * leave a request hanging for minutes with no error (the first live game, 2026-12-13), which looked like a Save
 * that did nothing.
 */
export const COMMAND_TIMEOUT_MS = 12_000;
/** The same for a Post with a Photo, which takes longer to send on a weak signal. */
export const PHOTO_TIMEOUT_MS = 60_000;

/** What a change that never reached the server says. */
export const UNREACHABLE =
  "Not saved: Elephant Exchange can't be reached. Check this device's internet connection (Wi-Fi or hotspot), then try again.";

/** Why a name was refused: someone else in the Game goes by it, in words to show; or another failure. */
async function refusalOf(res: Response, otherwise = "That didn't work. Please try again."): Promise<string> {
  if (res.status !== 409) return otherwise;
  const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  return body.message ?? body.error ?? otherwise;
}

export interface ApiOptions {
  /** Where live updates come from; the page's own origin when left out. */
  socketOrigin?: string;
  /** Socket.IO transports; left out, it starts with polling and upgrades, which gets through strict networks. */
  transports?: ("polling" | "websocket")[];
  /** What's kept on this device (Stars); the browser's localStorage when left out. */
  storage?: DeviceStorage;
  /** This device's clock (ms since 1970), which may be wrong; Date.now when left out. */
  now?: () => number;
  /**
   * The made-up Player this is, on the demo page's sample phone (Demo.tsx): the Host's own browser, acting as that
   * Player of a demo Game the Host runs. It counts as signed in, as that Player.
   */
  demoPlayer?: string;
  /** The build of the app running here (see buildOfPage); left out, as in development, it never asks to reload. */
  build?: string;
  /** Loads the page afresh; window.location.reload when left out. */
  reload?: () => void;
  /** Leaves for another address (a Game another server holds); window.location.replace when left out. */
  redirect?: (url: string) => void;
}

/** The build this page is running: the hash in its main script's name (index-<hash>.js), as the server works it out. */
export function buildOfPage(doc: Document = document): string | undefined {
  for (const script of doc.querySelectorAll<HTMLScriptElement>("script[src]")) {
    const hash = /\/assets\/index-([\w-]+)\.js/.exec(script.src)?.[1];
    if (hash) return hash;
  }
  return undefined;
}

export type DeviceStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * localStorage, or nothing if the browser won't allow it (some private windows throw): Stars then last
 * until the page is closed, which is fine for a party.
 */
function browserStorage(): DeviceStorage {
  const kept = new Map<string, string>();
  return {
    getItem: (key) => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return kept.get(key) ?? null;
      }
    },
    setItem: (key, value) => {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        kept.set(key, value);
      }
    },
  };
}

/** Talks to the server. Screens use this, never fetch directly, so tests can hand in a browser with a cookie jar. */
/** Whether a screen's live connection is up to date: "reconnecting" while it's down, and until it has caught up. */
export type Connection = "connected" | "reconnecting";

/** How long a first connection may take before the screen says it's still trying. */
export const FIRST_CONNECT_GRACE_MS = 4000;

/**
 * Follows a live connection and reports when it drops ("reconnecting") and when it's back and caught up
 * ("connected": the first copy of the Game after it's back, which the server sends on every connection). Says nothing
 * while the first connection is made, unless it's still failing after a short grace, and nothing when the page closes
 * the connection itself. Call `gotGame` for each copy of the Game; `stop` when done.
 */
export function trackConnection(
  socket: { on(event: string, fn: (...args: never[]) => void): unknown },
  report: (connection: Connection) => void,
  graceMs = FIRST_CONNECT_GRACE_MS,
) {
  let down = false;
  let everConnected = false;
  let grace: ReturnType<typeof setTimeout> | undefined;
  const drop = () => {
    clearTimeout(grace);
    grace = undefined;
    if (down) return;
    down = true;
    report("reconnecting");
  };
  socket.on("connect", () => {
    everConnected = true;
    clearTimeout(grace);
    grace = undefined;
  });
  socket.on("disconnect", (reason: string) => {
    if (reason !== "io client disconnect") drop();
  });
  socket.on("connect_error", () => {
    if (everConnected) drop();
    else if (!down && grace === undefined) grace = setTimeout(drop, graceMs);
  });
  return {
    gotGame() {
      if (!down) return;
      down = false;
      report("connected");
    },
    stop() {
      clearTimeout(grace);
    },
  };
}

export function createApi(fetchFn: typeof fetch = (input, init) => fetch(input, init), options: ApiOptions = {}) {
  const { demoPlayer } = options;
  const ownFetch = fetchFn; // before any demo Player is added, for `as`
  if (demoPlayer !== undefined) {
    // The demo page's sample phone: every request says which made-up Player it is; the server checks it may be.
    const plain = fetchFn;
    fetchFn = (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("x-demo-player", demoPlayer);
      return plain(input, { ...init, headers });
    };
  }
  // Every answer names the server's current build: once it isn't this page's, a newer app is out (a deploy).
  let newBuild: string | null = null;
  const newBuildWatchers = new Set<() => void>();
  if (options.build !== undefined) {
    const ours = options.build;
    const plain = fetchFn;
    fetchFn = async (input, init) => {
      const res = await plain(input, init);
      const live = res.headers.get("x-app-build");
      if (live && live !== ours && live !== newBuild) {
        newBuild = live;
        for (const watcher of newBuildWatchers) watcher();
      }
      return res;
    };
  }
  const storage = options.storage ?? browserStorage();
  // On the demo page the Host console and each sample phone share one browser's storage: each keeps its own Stars.
  const starsKey = (gameId: string) => (demoPlayer !== undefined ? `stars:${gameId}:${demoPlayer}` : `stars:${gameId}`);
  const now = options.now ?? (() => Date.now());

  const postJson = (path: string, body?: unknown) =>
    fetchFn(path, {
      method: "POST",
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });

  /** A demo visitor: from now on, the page reports how it's being used (signals.ts). */
  const reportVisitorSignals = () =>
    reportSignals((report) => {
      void fetchFn("/api/stats/signals", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(report) }).catch(() => {});
    });

  /**
   * A request from someone at the party that mustn't fail silently: undefined, never a throw, when there's no
   * network or no answer in `ms` (a phone that lost signal can leave a request hanging with no error).
   */
  const reach = async (path: string, init: RequestInit, ms = COMMAND_TIMEOUT_MS): Promise<Response | undefined> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      return await fetchFn(path, { ...init, signal: controller.signal });
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  };
  const reachJson = (path: string, body?: unknown) =>
    reach(path, { method: "POST", ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

  const sendJson = (method: string, path: string, body: unknown) =>
    fetchFn(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  /** PUTs an image as a multipart form, or DELETEs it when there's none. */
  const sendImage = (path: string, image: Blob | null) => {
    if (!image) return fetchFn(path, { method: "DELETE" });
    const form = new FormData();
    form.append("image", image, "image");
    return fetchFn(path, { method: "PUT", body: form });
  };

  return {
    /** This device's clock. */
    now,

    /**
     * This same browser acting as one of its demo Game's made-up Players, as the demo page's sample phone does: for
     * the Host to fill a new demo with what its guests might say (see Demo.tsx).
     */
    as(playerId: string): DemoActor {
      const { build: _ours, ...rest } = options; // the page itself watches for a new build
      return createApi(ownFetch, { ...rest, demoPlayer: playerId });
    },

    /** The newer build the server has, once an answer shows this page is out of date; null until then. */
    newBuild: () => newBuild,
    /** Calls `watcher` when a newer build turns up; returns how to stop. */
    onNewBuild(watcher: () => void): () => void {
      newBuildWatchers.add(watcher);
      return () => newBuildWatchers.delete(watcher);
    },
    /** Loads the page afresh, which picks up the newest build. */
    reloadPage: options.reload ?? (() => window.location.reload()),

    /** Who is signed in on this browser, if anyone. */
    async session(): Promise<Session | undefined> {
      if (demoPlayer !== undefined) return { email: "", feedbackOk: false, tipNoteRead: false, admin: false, visitor: false, myOptions: null, alwaysMyOptions: false, liteHost: false };
      const res = await fetchFn("/api/session");
      if (res.status === 401) return undefined;
      if (!res.ok) throw new Error(`session check failed: ${res.status}`);
      const session = (await res.json()) as Session;
      if (session.visitor) reportVisitorSignals();
      return session;
    },

    /** The signed-in person has read and considered Jim's tip note: New Game stops showing it, on every device. */
    async markTipNoteRead(): Promise<boolean> {
      return (await postJson("/api/me/tip-note-read", {})).ok;
    },

    /** Says whether it's OK to email the signed-in person to ask how it went. */
    async setFeedbackOk(ok: boolean): Promise<boolean> {
      return (await postJson("/api/me/feedback", { ok })).ok;
    },

    /**
     * `next`: the page of this app the emailed link should bring them back to. `feedbackOk`: they ticked "OK to
     * email me for feedback".
     */
    async requestLink(email: string, next?: string, feedbackOk = false): Promise<"sent" | "tooMany" | "invalidEmail" | "offSeason"> {
      const ref = storage.getItem("ref");
      const res = await postJson("/api/auth/link", {
        email,
        ...(next === undefined ? {} : { next }),
        ...(feedbackOk ? { feedbackOk } : {}),
        ...(ref ? { ref } : {}),
      });
      if (res.status === 202) return "sent";
      if (res.status === 429) return "tooMany";
      if (res.status === 400) return "invalidEmail";
      if (res.status === 403) return "offSeason";
      throw new Error(`asking for a link failed: ${res.status}`);
    },

    /** What every page needs to know about the site: whether it's resting for the season. In season if it can't be told. */
    async site(): Promise<Site> {
      try {
        const res = await fetchFn("/api/site");
        if (res.ok) return (await res.json()) as Site;
      } catch {
        // as in season
      }
      return { offSeason: false };
    },

    /** Off-season: signs this browser in as a lite Host, with no email (docs/off-season.md). */
    async startLiteHost(): Promise<OffSeasonHost | "tooMany"> {
      const res = await postJson("/api/off-season/host", {});
      if (res.status === 429) return "tooMany";
      if (!res.ok) throw new Error(`starting a lite Host failed: ${res.status}`);
      return (await res.json()) as OffSeasonHost;
    },

    /** Off-season: signs this browser in with a lite Host's key, the link they kept. */
    async openHostKey(key: string): Promise<boolean> {
      return (await postJson("/api/off-season/host-key", { key })).ok;
    },

    /** Uses up an emailed link; undefined if it was already used or has expired. */
    /**
     * Signs in with an emailed link; undefined if it has expired. A link opened before answers `{ reopened: hint }`
     * (whose it is, partly hidden) until it's sent again with `confirmed`: they said it's their address.
     */
    async redeemLink(token: string, confirmed = false): Promise<{ email: string } | { reopened: string } | undefined> {
      const res = await postJson("/api/auth/verify", confirmed ? { token, confirmed } : { token });
      if (res.status === 401 || res.status === 400) return undefined;
      if (res.status === 409) return { reopened: ((await res.json()) as { hint: string }).hint };
      if (!res.ok) throw new Error(`signing in failed: ${res.status}`);
      return (await res.json()) as { email: string };
    },

    /** Changes a Game's name, turn timer or who adds the Players; only those given. */
    async setGameOptions(
      gameId: string,
      options: { name?: string; tagline?: string; whenWhere?: string; later?: boolean; turnSeconds?: number; rosterMode?: RosterMode; approveNames?: boolean; postsPerMinute?: number; repitchMinutes?: number },
    ): Promise<SharedGame | undefined> {
      const res = await sendJson("PATCH", `/api/games/${encodeURIComponent(gameId)}/options`, options);
      return res.ok ? ((await res.json()) as SharedGame) : undefined;
    },

    /**
     * Sets the Game's party keyword, or takes it off (""): the Game as it now stands, or why not, in the Host's terms
     * (another party has it, or it's too short).
     */
    async setKeyword(gameId: string, keyword: string): Promise<{ ok: true; game: SharedGame } | { ok: false; message: string }> {
      const res = await sendJson("PUT", `/api/games/${encodeURIComponent(gameId)}/keyword`, { keyword });
      if (res.ok) return { ok: true, game: (await res.json()) as SharedGame };
      const said = (await res.json().catch(() => ({}))) as { message?: string };
      return { ok: false, message: said.message ?? "That didn't save. Please try again." };
    },

    /** The Game a party keyword is for, typed on the front page: "none" if no live Game has it, "tooMany" after many wrong tries. */
    async findByKeyword(keyword: string): Promise<{ gameId: string } | "none" | "tooMany"> {
      const res = await fetchFn(`/api/keywords/${encodeURIComponent(keyword.trim())}`);
      if (res.status === 429) return "tooMany";
      if (!res.ok) return "none";
      return (await res.json()) as { gameId: string };
    },

    /** The admin pages' lists: "notFound" for anyone who isn't an admin. */
    async adminPeople(): Promise<AdminPerson[] | "notFound"> {
      const res = await fetchFn("/api/admin/people");
      if (res.status === 404) return "notFound";
      if (!res.ok) throw new Error(`listing people failed: ${res.status}`);
      return (await res.json()) as AdminPerson[];
    },

    async adminStats(): Promise<StatsSummary | "notFound"> {
      const res = await fetchFn("/api/admin/stats");
      if (res.status === 404) return "notFound";
      if (!res.ok) throw new Error(`loading the statistics failed: ${res.status}`);
      return (await res.json()) as StatsSummary;
    },

    /** Every server's health, for the System page: "notFound" for anyone who isn't an admin. */
    async adminSystem(): Promise<SystemReport | "notFound"> {
      const res = await fetchFn("/api/admin/system");
      if (res.status === 404) return "notFound";
      if (!res.ok) throw new Error(`loading the servers' health failed: ${res.status}`);
      return (await res.json()) as SystemReport;
    },

    /** Leaves a Game out of the statistics (a trial run), or puts it back. */
    async adminExcludeFromStats(gameId: string, excluded: boolean): Promise<boolean> {
      return (await postJson(`/api/admin/stats/games/${encodeURIComponent(gameId)}`, { excluded })).ok;
    },

    /** Whether the signed-in person is asked how this Game went; null when signed out. */
    async feedbackFor(gameId: string): Promise<FeedbackAsk | null> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/feedback`);
      if (!res.ok) return null;
      return (await res.json()) as FeedbackAsk;
    },

    async giveFeedback(gameId: string, answer: FeedbackAnswer): Promise<boolean> {
      return (await postJson(`/api/games/${encodeURIComponent(gameId)}/feedback`, answer)).ok;
    },

    async suggest(comment: string): Promise<boolean> {
      return (await postJson("/api/feedback/suggestions", { comment })).ok;
    },

    /**
     * Lets someone try the demo without signing in: the server gives this browser a stand-in session for demo
     * Games (someone signed in keeps theirs). Throws ServerBusy when the server is too busy for another.
     */
    async startVisitor(): Promise<void> {
      const res = await postJson("/api/demo/visitor");
      if (res.status === 503) throw await busyFrom(res);
      if (!res.ok) throw new Error(`starting the demo failed: ${res.status}`);
      reportVisitorSignals();
    },

    /** A message to Jim from the contact form; `website` is the field only bots fill in. */
    async contact(message: string, replyTo: string, website = ""): Promise<"sent" | "tooMany" | "failed"> {
      try {
        const res = await postJson("/api/contact", { message, replyTo, website });
        return res.ok ? "sent" : res.status === 429 ? "tooMany" : "failed";
      } catch {
        return "failed";
      }
    },

    /** The testimonials on the front page. Empty if they can't be loaded: the page simply goes without. */
    async testimonials(): Promise<Testimonial[]> {
      try {
        const res = await fetchFn("/api/testimonials");
        return res.ok ? ((await res.json()) as Testimonial[]) : [];
      } catch {
        return [];
      }
    },

    /** The front page's counter strip and testimonials: only what the admin switched on. Nothing if they can't be loaded. */
    async frontPage(): Promise<FrontPage> {
      try {
        const res = await fetchFn("/api/front-page");
        if (res.ok) return (await res.json()) as FrontPage;
      } catch {
        // the page simply goes without
      }
      return { counter: null, testimonials: [] };
    },

    /** The front page's switches, with what each would show. */
    async adminFrontPage(): Promise<FrontPageAdmin | "notFound"> {
      const res = await fetchFn("/api/admin/front-page");
      if (res.status === 404) return "notFound";
      if (!res.ok) throw new Error(`loading the front page switches failed: ${res.status}`);
      return (await res.json()) as FrontPageAdmin;
    },

    /** The admin switches the counter strip or the testimonials on the front page on or off. */
    async adminSetFrontPage(name: "counter" | "testimonials", on: boolean): Promise<FrontPageAdmin | undefined> {
      const res = await postJson("/api/admin/front-page", { name, on });
      return res.ok ? ((await res.json()) as FrontPageAdmin) : undefined;
    },

    /** The admin puts a testimonial on the front page, or takes it down. */
    async publishFeedback(id: string, published: boolean): Promise<boolean> {
      return (await postJson(`/api/admin/feedback/${encodeURIComponent(id)}/published`, { published })).ok;
    },

    async adminFeedback(): Promise<FeedbackSummary | "notFound"> {
      const res = await fetchFn("/api/admin/feedback");
      if (res.status === 404) return "notFound";
      if (!res.ok) throw new Error(`loading the feedback failed: ${res.status}`);
      return (await res.json()) as FeedbackSummary;
    },

    /** Tells the statistics a Game used a feature only the browser sees, such as pasting the roster. */
    noteFeature(gameId: string, feature: "rosterPaste" | "share") {
      void postJson(`/api/games/${encodeURIComponent(gameId)}/features`, { feature }).catch(() => {});
    },

    /**
     * Notes where this browser arrived from, if the page's address says (?ref=linkedin): the first source is kept,
     * to go with a sign-in later, and the server counts the visit (once a visitor a day, with the page load).
     */
    noteArrival(search: string) {
      const ref = new URLSearchParams(search).get("ref")?.toLowerCase();
      if (!ref || !/^[a-z0-9_-]{1,32}$/.test(ref)) return;
      if (!storage.getItem("ref")) storage.setItem("ref", ref);
      void postJson("/api/stats/visit", { ref }).catch(() => {});
    },

    /** Tells the statistics this visitor reached the demo, by a tap inside the app the server doesn't see. */
    noteDemo() {
      void postJson("/api/stats/visit", { demo: true }).catch(() => {});
    },

    async adminGames(): Promise<AdminGame[] | "notFound"> {
      const res = await fetchFn("/api/admin/games");
      if (res.status === 404) return "notFound";
      if (!res.ok) throw new Error(`listing games failed: ${res.status}`);
      return (await res.json()) as AdminGame[];
    },

    /** The demo visitors, each labelled human, automated, ours or not sure, and our own marker. */
    async adminVisitors(): Promise<AdminVisitors | "notFound"> {
      const res = await fetchFn("/api/admin/visitors");
      if (res.status === 404) return "notFound";
      if (!res.ok) throw new Error(`listing visitors failed: ${res.status}`);
      return (await res.json()) as AdminVisitors;
    },

    async adminDeleteGame(id: string): Promise<boolean> {
      return (await fetchFn(`/api/admin/games/${encodeURIComponent(id)}`, { method: "DELETE" })).ok;
    },

    /** Deletes the smoke test's @example.com people, their Games and Organizations; says how many of each. */
    async adminDeleteTestData(): Promise<{ people: number; games: number; organizations: number } | undefined> {
      const res = await postJson("/api/admin/test-data/delete", {});
      return res.ok ? ((await res.json()) as { people: number; games: number; organizations: number }) : undefined;
    },

    /** What Delete demo data would delete: demo visitors' demo Games, their accounts, and the Photos in those Games. */
    async adminDemoData(): Promise<{ games: number; visitors: number; photos: number } | undefined> {
      const res = await fetchFn("/api/admin/demo-data");
      return res.ok ? ((await res.json()) as { games: number; visitors: number; photos: number }) : undefined;
    },

    /** Deletes it, after a backup (its file name comes back); an error says why, when nothing was deleted. */
    async adminDeleteDemoData(): Promise<{ games: number; visitors: number; photos: number; backup: string | null } | { error: string }> {
      const res = await postJson("/api/admin/demo-data/delete", {});
      if (res.ok) return (await res.json()) as { games: number; visitors: number; photos: number; backup: string | null };
      return { error: ((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Deleting failed: ${res.status}` };
    },

    async signOut(): Promise<void> {
      await postJson("/api/auth/sign-out");
    },

    async createGame({ name, orgId, options, start, looked, remember, demo, demoStart, later }: NewGameRequest): Promise<string> {
      const { activeSlots, maxSteals, ...rest } = options;
      const res = await postJson("/api/games", {
        settings: { activeSlots, maxSteals },
        ...rest,
        ...(name === undefined ? {} : { name }),
        ...(orgId ? { orgId } : {}),
        ...(start ? { start } : {}),
        ...(looked ? { looked } : {}),
        ...(remember === undefined ? {} : { remember }),
        ...(demo ? { demo } : {}),
        ...(demo && demoStart ? { demoStart } : {}),
        ...(later ? { later } : {}),
      });
      if (res.status === 503) throw await busyFrom(res);
      if (res.status !== 201) throw new Error(`creating a Game failed: ${res.status}`);
      return ((await res.json()) as { id: string }).id;
    },

    /** The Games the signed-in person runs, newest first. */
    async myGames(): Promise<MyGame[]> {
      const res = await fetchFn("/api/games");
      if (!res.ok) throw new Error(`listing Games failed: ${res.status}`);
      return (await res.json()) as MyGame[];
    },

    /** The Game, or undefined if there's no such Game. */
    async game(id: string): Promise<GameView | undefined> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(id)}`);
      if (res.status === 404) {
        // A Game another server holds (its id's tag names it): go there, and stay loading meanwhile.
        const body = (await res.json().catch(() => null)) as { redirect?: unknown } | null;
        const elsewhere = webAddress(body?.redirect);
        if (!elsewhere) return undefined;
        (options.redirect ?? ((url: string) => window.location.replace(url)))(elsewhere);
        return new Promise<never>(() => {});
      }
      if (!res.ok) throw new Error(`loading the Game failed: ${res.status}`);
      return (await res.json()) as GameView;
    },

    /** Makes an email a Co-host; `playsAs` links it to a Player the Host typed in, who hasn't signed in yet. */
    async addCohost(gameId: string, email: string, playsAs?: string): Promise<void> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/cohosts`, { email, ...(playsAs ? { playsAs } : {}) });
      if (res.status !== 204) throw new Error(`adding a Co-host failed: ${res.status}`);
    },

    /** Everyone the Game knows, for the Host's Co-hosts panel. */
    async people(gameId: string): Promise<Person[]> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/people`);
      if (!res.ok) throw new Error(`loading the people failed: ${res.status}`);
      return ((await res.json()) as { people: Person[] }).people;
    },

    /** The Host switches someone's Co-host role on or off, or says which Player they play as (null: none). */
    async setPerson(gameId: string, key: string, change: { cohost?: boolean; playsAs?: string | null }): Promise<void> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/people/${encodeURIComponent(key)}`, change);
      if (res.status !== 204) throw new Error(`changing a Co-host failed: ${res.status}`);
    },

    /** Which Players are the Host or a Co-host, for their consoles. */
    /** For the Host and Co-hosts: the Players with emails, and whether each has opened the Game signed in. */
    /** For the Host and Co-hosts: who's watching (signed in, not playing), by name. */
    async watchers(gameId: string): Promise<Watcher[]> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/watchers`);
      if (!res.ok) throw new Error(`loading who's watching failed: ${res.status}`);
      return ((await res.json()) as { watchers: Watcher[] }).watchers;
    },

    async guestList(gameId: string): Promise<GuestListEntry[]> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/guest-list`);
      if (!res.ok) throw new Error(`loading the guest list failed: ${res.status}`);
      return ((await res.json()) as { players: GuestListEntry[] }).players;
    },

    /** Adds a Player with their email: whoever signs in with it is that Player. Says why not, if refused. */
    async addGuest(gameId: string, name: string, email: string): Promise<{ ok: true } | { ok: false; message: string }> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/guest-list`, { name, email });
      if (res.ok) return { ok: true };
      if (res.status === 409) return { ok: false, message: ((await res.json()) as { message: string }).message };
      if (res.status === 400) return { ok: false, message: "That doesn't look like an email address" };
      return { ok: false, message: "Something went wrong" };
    },

    /** Emails personal invitations: to these Players, or to everyone listed who isn't in or invited yet. */
    async sendInvitations(gameId: string, playerIds?: string[]): Promise<{ sent: string[]; notSent: { playerId: string; reason: string }[] } | { error: string }> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/invitations`, playerIds ? { playerIds } : {});
      if (res.ok) return (await res.json()) as { sent: string[]; notSent: { playerId: string; reason: string }[] };
      return { error: res.status === 409 ? "The Game is over." : "The invitations couldn't be sent just now. Please try again." };
    },

    /**
     * Opens a personal invitation: signed in, and which Game; or refused (used already, or a Host's), with a hint of
     * the address it went to; or "expired".
     */
    async openInvitation(token: string): Promise<{ gameId: string } | { refused: "used" | "staff"; gameId: string; hint: string } | "expired"> {
      const res = await postJson("/api/auth/invitation", { token });
      if (res.ok) return { gameId: ((await res.json()) as { gameId: string }).gameId };
      if (res.status === 409) return (await res.json()) as { refused: "used" | "staff"; gameId: string; hint: string };
      if (res.status === 401 || res.status === 400) return "expired";
      throw new Error(`opening the invitation failed: ${res.status}`);
    },

    /** For an invitation already used: a sign-in link to the address it went to. */
    async invitationLink(token: string): Promise<"sent" | "tooMany" | "expired" | "failed"> {
      const res = await postJson("/api/auth/invitation/link", { token });
      return res.status === 202 ? "sent" : res.status === 429 ? "tooMany" : res.status === 401 ? "expired" : "failed";
    },

    /** Gives a Player an email, changes it, or takes it off (null). Says why not, if refused. */
    async setPlayerEmail(gameId: string, playerId: string, email: string | null): Promise<{ ok: true } | { ok: false; message: string }> {
      const res = await sendJson("PUT", `/api/games/${encodeURIComponent(gameId)}/players/${encodeURIComponent(playerId)}/email`, { email });
      if (res.ok) return { ok: true };
      if (res.status === 409) return { ok: false, message: ((await res.json()) as { message: string }).message };
      if (res.status === 400) return { ok: false, message: "That doesn't look like an email address" };
      return { ok: false, message: "Something went wrong" };
    },

    async staff(gameId: string): Promise<StaffMember[]> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/staff`);
      if (!res.ok) throw new Error(`loading the Co-hosts failed: ${res.status}`);
      return ((await res.json()) as { staff: StaffMember[] }).staff;
    },

    /** The Game's Co-hosts' emails (the Host isn't among them). */
    async cohosts(gameId: string): Promise<string[]> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/cohosts`);
      if (!res.ok) throw new Error(`loading the Co-hosts failed: ${res.status}`);
      return ((await res.json()) as { cohosts: string[] }).cohosts;
    },

    async removeCohost(gameId: string, email: string): Promise<void> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/cohosts/${encodeURIComponent(email)}`, { method: "DELETE" });
      if (res.status !== 204) throw new Error(`removing a Co-host failed: ${res.status}`);
    },

    /**
     * Calls onGame with the whole Game now, and again after every change, until the returned function is called.
     * After a phone sleeps, Socket.IO reconnects by itself and the server sends the whole Game again.
     */
    watch(
      gameId: string,
      onGame: (game: SharedGame) => void,
      onMissing?: () => void,
      onPostsChanged?: () => void,
      onStaffChanged?: () => void,
      /** Told when the connection drops and when it's back and caught up (see trackConnection). */
      onConnection?: (connection: Connection) => void,
      /** Told when the Host puts someone's email on the guest list: the person looking may now be that Player. */
      onGuestListChanged?: () => void,
    ): () => void {
      // The Game goes in the connection's URL, where Caddy can see it to route by Game (docs/scale-plan.md).
      const socketOptions = { query: { game: gameId }, ...(options.transports ? { transports: options.transports } : {}) };
      const socket = options.socketOrigin ? io(options.socketOrigin, socketOptions) : io(socketOptions);
      const tracker = trackConnection(socket, (c) => onConnection?.(c));
      socket.on("game", (game: SharedGame) => {
        onGame(game);
        tracker.gotGame();
      });
      if (onPostsChanged) socket.on("posts", onPostsChanged);
      if (onStaffChanged) socket.on("staff", onStaffChanged);
      if (onGuestListChanged) socket.on("guestList", onGuestListChanged);
      socket.on("connect_error", (err) => {
        if (err.message === "Game not found") {
          socket.close();
          tracker.stop();
          onMissing?.();
        }
      });
      return () => {
        tracker.stop();
        socket.close();
      };
    },

    /** Adds the signed-in person to a Self sign-up Game as a Player with this name. */
    async join(gameId: string, name: string): Promise<{ ok: true; game: SharedGame; me: { playerId: string } } | { ok: false; message: string }> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/join`, { name });
      if (res.ok) {
        const { me, ...game } = (await res.json()) as SharedGame & { me: { playerId: string } };
        return { ok: true, game, me };
      }
      if (res.status === 409) return { ok: false, message: ((await res.json()) as { message: string }).message };
      if (res.status === 403) return { ok: false, message: "The Host adds the Players in this Game." };
      if (res.status === 401) return { ok: false, message: "Please sign in again." };
      return { ok: false, message: "Something went wrong. Please try again." };
    },

    /** The Gifts this device has Starred in a Game. Personal: they never leave the device. */
    stars(gameId: string): string[] {
      try {
        const kept: unknown = JSON.parse(storage.getItem(starsKey(gameId)) ?? "[]");
        return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === "string") : [];
      } catch {
        return [];
      }
    },

    /** The name this phone last posted or joined as, to fill in next time. Kept on the phone only. */
    guestName(): string {
      return storage.getItem("guestName") ?? "";
    },

    setGuestName(name: string): void {
      storage.setItem("guestName", name);
    },

    setStars(gameId: string, giftIds: string[]): void {
      storage.setItem(starsKey(gameId), JSON.stringify(giftIds));
    },

    /** The Feed as this viewer may see it, newest first. */
    async posts(gameId: string): Promise<Post[]> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/posts`);
      if (!res.ok) throw new Error(`loading the Chat failed: ${res.status}`);
      return (await res.json()) as Post[];
    },

    /** `name` is what a Guest posts as; a Player always posts as their Player. */
    /** Posts words and/or a Photo. A Photo goes as a multipart form; words alone as JSON. */
    async post(
      gameId: string,
      { photo, ...post }: { text: string; name?: string; giftId?: string; replyTo?: string; photo?: Blob },
    ): Promise<"posted" | "paused" | "muted" | "nameTaken" | "tooSoon" | "notPhoto" | "tooBig" | "offline" | "failed"> {
      const path = `/api/games/${encodeURIComponent(gameId)}/posts`;
      let res: Response | undefined;
      if (photo) {
        const form = new FormData();
        for (const [k, v] of Object.entries(post)) if (v) form.append(k, v);
        form.append("photo", photo, "photo.jpg");
        // A Photo on a weak signal takes a while; still, not for ever.
        res = await reach(path, { method: "POST", body: form }, PHOTO_TIMEOUT_MS);
      } else {
        res = await reachJson(path, post);
      }
      if (!res) return "offline";
      if (res.status === 201) return "posted";
      if (res.status === 409) {
        const code = ((await res.json().catch(() => ({}))) as { code?: string }).code;
        return code === "Muted" ? "muted" : code === "NameTaken" ? "nameTaken" : "paused";
      }
      if (res.status === 429) return "tooSoon";
      if (res.status === 413) return "tooBig";
      if (res.status === 400 && photo) return "notPhoto";
      return "failed";
    },

    async setModeration(gameId: string, mode: Moderation): Promise<boolean> {
      return (await postJson(`/api/games/${encodeURIComponent(gameId)}/moderation`, { mode })).ok;
    },

    /** Puts a Reaction on a Post (`on`) or takes it back. */
    async react(gameId: string, postId: string, emoji: Emoji, on: boolean): Promise<boolean> {
      const res = await reachJson(`/api/games/${encodeURIComponent(gameId)}/posts/${encodeURIComponent(postId)}/reactions`, { emoji, on });
      return res?.ok ?? false;
    },

    /** Approves a Pending Post or shows a Hidden one again ("visible"), or hides it. */
    /** Says which Gift a Post is about after posting (null for none): for its poster, the Host and Co-hosts. */
    async setPostGift(gameId: string, postId: string, giftId: string | null): Promise<boolean> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/posts/${encodeURIComponent(postId)}/gift`, { giftId });
      return res.status === 204;
    },

    /**
     * Mutes or unmutes whoever wrote a Post; muting can hide all their Posts too, which unmuting brings back, and
     * last `minutes` (it then ends by itself) rather than until unmuted.
     */
    async mute(gameId: string, postId: string, muted: boolean, hidePosts = false, minutes?: number): Promise<boolean> {
      const body = { postId, muted, ...(hidePosts ? { hidePosts } : {}), ...(minutes !== undefined ? { minutes } : {}) };
      return (await postJson(`/api/games/${encodeURIComponent(gameId)}/mute`, body)).status === 204;
    },
    /** The Host or a Co-host deletes a Post for good, Photo and all. */
    async deletePost(gameId: string, postId: string): Promise<boolean> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/posts/${encodeURIComponent(postId)}`, { method: "DELETE" });
      return res.status === 204;
    },

    /** Changes the name the person looking goes by in this Game, unless the Host has locked it. */
    async changeMyName(gameId: string, name: string): Promise<"ok" | "waiting" | "locked" | "failed" | { taken: string }> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/me/name`, { name });
      if (res.status === 409) {
        const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
        return body.code === "NameTaken" ? { taken: body.message ?? "Someone here already goes by that name." } : "locked";
      }
      return res.status === 204 ? "ok" : res.status === 202 ? "waiting" : "failed";
    },

    /** In a Host-entered Game: asks the Host to add the person looking as a Player, by this name. */
    async askToPlay(gameId: string, name: string): Promise<{ ok: true } | { ok: false; message: string }> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/ask-to-play`, { name });
      return res.ok ? { ok: true } : { ok: false, message: await refusalOf(res) };
    },

    /** Takes back a request to play. */
    async stopAsking(gameId: string): Promise<boolean> {
      return (await fetchFn(`/api/games/${encodeURIComponent(gameId)}/ask-to-play`, { method: "DELETE" })).ok;
    },

    /** For the Staff: who's asking to be added as a Player. */
    async askingToPlay(gameId: string): Promise<AskingToPlay[]> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/asking`);
      if (!res.ok) throw new Error(`loading who's asking to play failed: ${res.status}`);
      return ((await res.json()) as { asking: AskingToPlay[] }).asking;
    },

    /** The Staff add someone asking to play as a Player, or not. */
    async answerAsk(gameId: string, key: string, add: boolean): Promise<{ ok: true } | { ok: false; message: string }> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/asking`, { key, add });
      return res.ok ? { ok: true } : { ok: false, message: await refusalOf(res) };
    },

    /** The Staff let everyone in the waiting room in, as Players; `stayed`: those whose name someone else goes by. */
    async letEveryoneIn(gameId: string): Promise<{ added: number; stayed: string[] } | null> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/asking/all`, {});
      return res.ok ? ((await res.json()) as { added: number; stayed: string[] }) : null;
    },

    /** For the Staff: Players who took themselves off the Players lately, for a note until someone says OK. */
    async leftPlayers(gameId: string): Promise<LeftPlayer[]> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/left`);
      if (!res.ok) throw new Error(`loading who left failed: ${res.status}`);
      return ((await res.json()) as { left: LeftPlayer[] }).left;
    },

    /** The Staff have seen that someone left: the note goes, on every console. */
    async dismissLeft(gameId: string, key: string): Promise<boolean> {
      return (await fetchFn(`/api/games/${encodeURIComponent(gameId)}/left/${encodeURIComponent(key)}`, { method: "DELETE" })).ok;
    },

    /** Under Approve names: the names people asked for, waiting for the Host or a Co-host. */
    async pendingNames(gameId: string): Promise<PendingName[]> {
      const res = await fetchFn(`/api/games/${encodeURIComponent(gameId)}/names/pending`);
      if (!res.ok) throw new Error(`loading the names waiting failed: ${res.status}`);
      return ((await res.json()) as { pending: PendingName[] }).pending;
    },

    async approveName(gameId: string, key: string): Promise<{ ok: true } | { ok: false; message: string }> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/names/approve`, { key });
      return res.status === 204 ? { ok: true } : { ok: false, message: await refusalOf(res) };
    },

    /** The Host or a Co-host renames a Player, or whoever wrote a Post, everywhere; `locked` keeps them from changing it. */
    async rename(gameId: string, who: RenameWho, name: string, locked: boolean): Promise<{ ok: true } | { ok: false; message: string }> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/names`, { ...who, name, locked });
      return res.status === 204 ? { ok: true } : { ok: false, message: await refusalOf(res) };
    },

    /** Hides a Post (with every reply under it, given `thread`), or shows it again with whatever was hidden with it. */
    /** Writes, changes or (with empty text) removes a part of a Gift's Pitch: the viewer's own, or for a Host, `playerId`'s. */
    async setPitch(
      gameId: string,
      giftId: string,
      { tagline = "", text = "", photo, removePhoto }: { tagline?: string; text?: string; photo?: Blob; removePhoto?: boolean },
      playerId?: string,
    ): Promise<"saved" | "notPhoto" | "tooBig" | "failed"> {
      const path = `/api/games/${encodeURIComponent(gameId)}/gifts/${encodeURIComponent(giftId)}/pitch`;
      let res: Response;
      if (photo) {
        const form = new FormData();
        for (const [k, v] of Object.entries({ tagline, text, playerId })) if (v) form.append(k, v);
        form.append("photo", photo, "photo.jpg");
        res = await fetchFn(path, { method: "PUT", body: form });
      } else {
        res = await sendJson("PUT", path, { tagline, text, ...(removePhoto ? { removePhoto } : {}), ...(playerId ? { playerId } : {}) });
      }
      if (res.ok) return "saved";
      if (res.status === 413) return "tooBig";
      if (res.status === 400 && photo) return "notPhoto";
      return "failed";
    },

    /** "Pitch it again": back to the top of the Feed. Or how many seconds until that's allowed. */
    async repitch(gameId: string, giftId: string, playerId?: string): Promise<"sent" | { wait: number } | "failed"> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/gifts/${encodeURIComponent(giftId)}/pitch/again`, playerId ? { playerId } : {});
      if (res.ok) return "sent";
      if (res.status === 429) return { wait: ((await res.json().catch(() => ({}))) as { wait?: number }).wait ?? 60 };
      return "failed";
    },

    async setPostStatus(gameId: string, postId: string, status: "visible" | "hidden", thread = false): Promise<boolean> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/posts/${encodeURIComponent(postId)}/status`, {
        status,
        ...(thread ? { thread } : {}),
      });
      return res.ok;
    },

    /** Restarts a Player's countdown; the Game as it now stands, or undefined if that didn't work. */
    /** The Host deletes their own Game, with everything in it. */
    async deleteGame(id: string): Promise<boolean> {
      return (await fetchFn(`/api/games/${encodeURIComponent(id)}`, { method: "DELETE" })).ok;
    },

    /** The Organizer deletes their Organization; Games that used its look keep going. */
    async deleteOrg(id: string): Promise<boolean> {
      return (await fetchFn(`/api/orgs/${encodeURIComponent(id)}`, { method: "DELETE" })).ok;
    },

    async createOrg(name: string): Promise<string> {
      const res = await postJson("/api/orgs", { name });
      if (res.status !== 201) throw new Error(`creating an Organization failed: ${res.status}`);
      return ((await res.json()) as { id: string }).id;
    },

    /** The Organizations the signed-in person is the Organizer of. */
    async myOrgs(): Promise<MyOrg[]> {
      // Only ever offered as choices: if they can't be loaded (offline, or signed out), there are none to offer.
      const res = await fetchFn("/api/orgs").catch(() => undefined);
      return res?.ok ? ((await res.json()) as MyOrg[]) : [];
    },

    async editOrg(orgId: string, change: { name?: string } & ColorChange): Promise<MyOrg | undefined> {
      const res = await sendJson("PATCH", `/api/orgs/${encodeURIComponent(orgId)}`, change);
      return res.ok ? ((await res.json()) as MyOrg) : undefined;
    },

    /** Sets (with a file) or removes (null) an Organization's logo or background. */
    async setOrgImage(orgId: string, kind: ThemeImage, image: Blob | null): Promise<MyOrg | undefined> {
      const res = await sendImage(`/api/orgs/${encodeURIComponent(orgId)}/${kind}`, image);
      return res.ok ? ((await res.json()) as MyOrg) : undefined;
    },

    /** Picks the Organization whose Theme the Game shows (null for none). */
    async setGameOrg(gameId: string, orgId: string | null): Promise<boolean> {
      return (await postJson(`/api/games/${encodeURIComponent(gameId)}/org`, { orgId })).ok;
    },

    async editGameTheme(gameId: string, change: ColorChange): Promise<boolean> {
      return (await sendJson("PATCH", `/api/games/${encodeURIComponent(gameId)}/theme`, change)).ok;
    },

    /** Sets (with a file) or removes (null) the Game's own logo or background. */
    async setGameImage(gameId: string, kind: ThemeImage, image: Blob | null): Promise<boolean> {
      return (await sendImage(`/api/games/${encodeURIComponent(gameId)}/theme/${kind}`, image)).ok;
    },

    /** Opens or closes the vote. Closing with Gifts tied for most needs `winner`; without it, the tied Gifts come back. */
    async setVoteStatus(gameId: string, status: "open" | "closed", winner?: string): Promise<"ok" | { tied: string[] } | "failed"> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/vote/status`, winner ? { status, winner } : { status });
      if (res.ok) return "ok";
      if (res.status === 409) {
        const body = (await res.json()) as { code: string; tied?: string[] };
        if (body.code === "Tie" && body.tied) return { tied: body.tied };
      }
      return "failed";
    },

    async setScreen(gameId: string, mode: ScreenMode): Promise<boolean> {
      return (await postJson(`/api/games/${encodeURIComponent(gameId)}/screen`, { mode })).ok;
    },

    async setVoteDisplay(gameId: string, display: VoteDisplay): Promise<boolean> {
      return (await postJson(`/api/games/${encodeURIComponent(gameId)}/vote/display`, { display })).ok;
    },

    /** Casts or moves this person's vote; the Gift they now vote for, or undefined if it didn't count. */
    async vote(gameId: string, giftId: string): Promise<string | undefined> {
      const res = await reachJson(`/api/games/${encodeURIComponent(gameId)}/vote`, { giftId });
      if (!res) return undefined;
      return res.ok ? ((await res.json()) as { myVote: string }).myVote : undefined;
    },

    async resetTimer(gameId: string, playerId: string): Promise<SharedGame | undefined> {
      const res = await postJson(`/api/games/${encodeURIComponent(gameId)}/timer`, { playerId });
      return res.ok ? ((await res.json()) as SharedGame) : undefined;
    },

    /** `draws`: in a demo Game, who the Draws this command makes pick, in order (the guided tour's, ADR 0006). */
    /** The Host or a Co-host opens check-in, in a Game made for later. */
    async openCheckIn(gameId: string): Promise<CommandResult> {
      return commandResult(await postJson(`/api/games/${encodeURIComponent(gameId)}/check-in`));
    },
    /** A Player answers "Did you bring your gift today?": yes checks them in; no makes them a Guest who watches. */
    async checkIn(gameId: string, playing: boolean): Promise<CommandResult> {
      const res = await reachJson(`/api/games/${encodeURIComponent(gameId)}/me/check-in`, { playing });
      return res ? commandResult(res) : { ok: false, code: "Unreachable", message: UNREACHABLE };
    },

    /** Never throws: a change that can't reach the server (offline, or no answer in time) comes back "Unreachable". */
    async command(gameId: string, command: Command, draws?: string[]): Promise<CommandResult> {
      const path = `/api/games/${encodeURIComponent(gameId)}/commands`;
      const headers: Record<string, string> = { "content-type": "application/json", ...(draws ? { "x-demo-draws": draws.join(",") } : {}) };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), COMMAND_TIMEOUT_MS);
      try {
        const res = await fetchFn(path, { method: "POST", headers, body: JSON.stringify(command), signal: controller.signal });
        return await commandResult(res);
      } catch {
        return { ok: false, code: "Unreachable", message: UNREACHABLE };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** A command's answer: the Game as it now stands, or why it was refused, in words to show. */
async function commandResult(res: Response): Promise<CommandResult> {
  if (res.ok) return { ok: true, game: (await res.json()) as GameView };
  if (res.status === 409) return { ok: false, ...((await res.json()) as { code: RuleErrorCode; message: string }) };
  if (res.status === 401 || res.status === 403) return { ok: false, code: "Forbidden", message: "Only the Host and Co-hosts can do that." };
  return { ok: false, code: "Failed", message: "Something went wrong. Please try again." };
}

export type Api = ReturnType<typeof createApi>;
/** What a demo Game's made-up Player can do, through `Api.as`. */
export interface DemoActor {
  post: Api["post"];
  posts: Api["posts"];
  react: Api["react"];
}
