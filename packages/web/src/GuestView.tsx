import { CheckInAsk, LeavePlayers } from "./CheckIn.js";
import { MyName } from "./Rename.js";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLocation } from "react-router";
import type { GameView, Post, SharedGame, Viewer } from "./api.js";
import { useApi } from "./ApiContext.js";
import { Composer, Feed } from "./Feed.js";
import { SignInForm, useSignedIn } from "./SignIn.js";
import { ThemeLogo } from "./theme.js";
import { VotePanel } from "./Vote.js";
import { FeedbackCard } from "./Feedback.js";
import { HighlightsLink } from "./HighlightsPage.js";
import { AskToPlay, GiftPromise, knownIn, useWatching, Welcome, WelcomeForm, WhenWhere } from "./Welcome.js";
import { showGift } from "./GiftPosts.js";
import { deckLine, placeInLine } from "./onDeck.js";
import { InviteQr } from "./InviteQr.js";
import { Gifts, type Stars } from "./GiftsList.js";
import { PitchNudge, useJustOpened } from "./PitchNudge.js";

/** A guest's phone: the tab bar, the Your Turn / On Deck banner, who's up, and joining the Game (from GamePage). */

/** What the phone shows: a tab, or "post", the Composer, reached from the Chat tab's "Write a Post" (not a tab of its own). */
export type GuestTab = "gifts" | "players" | "feed" | "post" | "invite";
export const guestTabs: { id: Exclude<GuestTab, "post">; icon: string; label: string }[] = [
  { id: "gifts", icon: "🎁", label: "Gifts" },
  // You (your own name, turn and gift) at the top, then every Player and who has yet to pick.
  { id: "players", icon: "👥", label: "Players" },
  { id: "feed", icon: "💬", label: "Chat" },
  // The Game's QR code, for someone else in the room to scan from this phone. Gone once the Game is over.
  { id: "invite", icon: "🔳", label: "Invite" },
];

/**
 * A guest's phone (anyone who doesn't run the Game): who's up in a bar pinned to the top, the Gifts first, and a tab
 * bar, always in reach at the bottom, for themselves, the Feed and posting. The Feed's newest Post is at the top.
 */
export function GuestView({
  game,
  accept,
  posts,
  reloadFeed,
  stars,
  joinOffered,
  players,
  signedIn,
  welcome,
}: {
  game: GameView;
  accept: (game: SharedGame | null, viewer?: Partial<Viewer>) => void;
  posts: Post[];
  reloadFeed: () => void;
  stars: Stars;
  joinOffered: boolean;
  players: ReactNode;
  signedIn: boolean | "loading";
  /** Whether a newcomer gets the welcome screen first: not on the front page's sample phone. */
  welcome: boolean;
}) {
  const [tab, setTab] = useState<GuestTab>("gifts");
  // Writing a Post is part of the Chat: its tab stays lit.
  const shownTab = tab === "post" ? "feed" : tab;
  const [justOpened, nudged] = useJustOpened(game);
  const [watching, watch] = useWatching(game.id);
  const unread = useUnreadPosts(game.id, posts, tab === "feed");
  // A Gift to show once the Gifts tab is up: from "about Mug" in the Feed.
  const [showing, setShowing] = useState<string | null>(null);
  useEffect(() => {
    if (tab !== "gifts" || !showing) return;
    showGift(showing);
    setShowing(null);
  }, [tab, showing]);
  // When the Game ends, everyone is wanted on the Gifts, where the Worst Gift Vote happens.
  useEffect(() => {
    if (game.phase === "ended") setTab("gifts");
  }, [game.phase]);
  const myName = game.me && game.players.find((p) => p.id === game.me!.playerId)?.name;
  const myId = game.me?.playerId;
  const myTurn = myId !== undefined && game.active.includes(myId);
  const place = placeInLine(game, myId);
  const onDeck = place === "deck";
  const holding = myId !== undefined ? game.gifts.find((g) => g.holderId === myId) : undefined;
  const newcomer = !knownIn(game) && game.phase !== "ended";

  // Someone new to the Game: who they are and whether they brought a gift, or just watch (ADR 0007).
  // Not until it's known whether they're signed in: the Game showing first and then giving way would be a flicker.
  if (welcome && newcomer && !watching)
    return signedIn === "loading" ? <p className="muted">Loading…</p> : <Welcome game={game} signedIn={signedIn} accept={accept} onWatch={watch} />;

  return (
    <div className="guest">
      <div className="guest-top">
        <StatusBar game={game} mine={myTurn} />
        <TurnBanner
          game={game}
          myTurn={myTurn}
          onDeck={onDeck}
          soon={place === "soon"}
          onGifts={tab === "gifts"}
          toGifts={() => {
            setTab("gifts");
            window.scrollTo?.(0, 0);
          }}
        />
      </div>
      <header className="guest-head">
        <ThemeLogo theme={game.theme} />
        <h2>{game.name}</h2>
        {game.tagline && <p className="game-tagline">{game.tagline}</p>}
        {game.phase === "setup" && <WhenWhere game={game} />}
      </header>
      <CheckInAsk game={game} accept={accept} />

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${shownTab}`} className="stack">
        {tab === "gifts" && (
          <>
            {game.phase === "ended" && <HighlightsLink game={game} />}
            {game.phase === "ended" && <VotePanel game={game} accept={accept} />}
            {game.phase === "ended" && <FeedbackCard game={game} />}
            {game.phase === "setup" && myName && (
              <p className="card you">
                You're in as <strong>{myName}</strong>. The Gifts show up here once the Host starts.
              </p>
            )}
            {(joinOffered || newcomer) && (
              <button className="secondary" onClick={() => setTab("players")}>
                {joinOffered ? "Playing? Join the Game" : "Join in to chat and post"}
              </button>
            )}
            {game.gifts.length > 0 ? (
              <Gifts game={game} stars={stars} posts={posts} reload={reloadFeed} />
            ) : (
              <p className="card muted">No Gifts opened yet. They'll show up here as they're opened.</p>
            )}
          </>
        )}
        {tab === "players" && (
          <>
            {myTurn && <p className="card your-turn">It's your turn!</p>}
            {myName ? (
              <section className="card you" aria-label="You">
                <p>You're playing as {myName}</p>
                <MyName game={game} onChanged={(myName) => accept(null, { myName })} />
                {onDeck && <p>You're on deck: get ready!</p>}
                {place === "soon" && <p>You're up soon, after the next turn: start thinking about your gift.</p>}
                {holding && (
                  <p>You're holding: {holding.name}</p>
                )}
                <LeavePlayers game={game} accept={accept} />
              </section>
            ) : newcomer && signedIn !== "loading" ? (
              <WelcomeForm game={game} signedIn={signedIn} accept={accept} />
            ) : joinOffered ? (
              <JoinPanel game={game} onJoined={accept} />
            ) : (
              <AskToPlay game={game} accept={accept} />
            )}
            {!game.me && (game.myName?.name || game.myName?.pending) && (
              <section className="card" aria-label="Your name">
                <p>You're posting as {game.myName.name ?? "Guest"}</p>
                {!game.asking && game.phase !== "ended" && (
                  <p className="muted">👓 You're watching, not in the swap, so your name won't be called. Brought a gift? Join in above.</p>
                )}
                <MyName
                  game={game}
                  onChanged={(myName) => {
                    accept(null, { myName });
                    reloadFeed();
                  }}
                />
              </section>
            )}
            {players}
          </>
        )}
        {tab === "feed" && (
          <>
            {game.phase !== "ended" && (
              <button className="secondary" onClick={() => setTab("post")}>
                📷 Write a Post
              </button>
            )}
            <Feed
              game={game}
              posts={posts}
              reload={reloadFeed}
              offerSignIn={false}
              composer={false}
              onJoinIn={() => {
                setTab("players");
                window.scrollTo?.(0, 0);
              }}
              onShowGift={(giftId) => {
                setTab("gifts");
                setShowing(giftId);
              }}
            />
          </>
        )}
        {tab === "invite" && game.phase !== "ended" && <InviteQr game={game} accept={accept} />}
        {tab === "post" && (
          <section className="card">
            <h2>Post</h2>
            {game.phase === "ended" ? (
              <p className="muted">The Game is over, so posting has closed.</p>
            ) : (
              <>
                <Composer
                  game={game}
                  offerSignIn
                  onPosted={() => {
                    reloadFeed();
                    setTab("feed");
                  }}
                />
                <button type="button" className="link" onClick={() => setTab("feed")}>
                  ← Back to Chat
                </button>
              </>
            )}
          </section>
        )}
      </div>

      <nav className="tabbar" role="tablist" aria-label="Game">
        {guestTabs.filter((t) => t.id !== "invite" || game.phase !== "ended").map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            aria-selected={shownTab === t.id}
            aria-controls={`panel-${t.id}`}
            className={t.id === "players" && myTurn ? "alert" : undefined}
            aria-label={t.id === "feed" && unread > 0 ? `${t.label}, ${unread} new` : undefined}
            onClick={() => {
              setTab(t.id);
              window.scrollTo?.(0, 0);
            }}
          >
            <span aria-hidden="true">{t.icon}</span>
            {t.label}
            {t.id === "feed" && unread > 0 && (
              <span className="tab-badge" aria-hidden="true">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>
        ))}
      </nav>
      {justOpened && (
        <PitchNudge
          game={game}
          gift={justOpened}
          onClose={nudged}
          onPitched={() => {
            nudged();
            reloadFeed();
          }}
        />
      )}
    </div>
  );
}

/** When a Post last reached the top of the Feed: when posted, or when its Pitch was sent again. */
export const postedAt = (p: Post) => p.bumpedAt ?? p.createdAt;

/**
 * How many Posts others made since this phone last had the Feed open: the bubble on the Feed tab, so a guest who's
 * busy on the Gifts sees the Feed is lively without anything pushed in front of them. Remembered per Game on this
 * phone (a reload doesn't reset it); a Pitch sent to the top again counts as new.
 */
export function useUnreadPosts(gameId: string, posts: Post[], looking: boolean): number {
  const key = `ee-feed-seen-${gameId}`;
  const [seen, setSeen] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(key)) || 0;
    } catch {
      return 0;
    }
  });
  const newest = posts.reduce((n, p) => Math.max(n, postedAt(p)), 0);
  useEffect(() => {
    if (!looking || newest <= seen) return;
    setSeen(newest);
    try {
      localStorage.setItem(key, String(newest));
    } catch {
      // private browsing: it's just forgotten on reload
    }
  }, [looking, newest, seen, key]);
  if (looking) return 0;
  return posts.filter((p) => p.status === "visible" && !p.mine && postedAt(p) > seen).length;
}

/**
 * Who's up and who's on deck, pinned to the top of a guest's phone. One row when 1 or 2 take a turn at once;
 * with more, Up now and On deck get a row each so the names have room.
 */
/**
 * A Player's turn is close: a banner under who's up, on whichever tab they're on, so a guest reading the Chat or
 * posting doesn't miss it. A short buzz when it starts, where the phone can (not when the page opens on it).
 */
export function TurnBanner({
  game,
  myTurn,
  onDeck,
  soon = false,
  onGifts,
  toGifts,
}: {
  game: GameView;
  myTurn: boolean;
  onDeck: boolean;
  /** Drawn, in the heads-up place after On Deck: a quieter banner, no buzz. */
  soon?: boolean;
  onGifts: boolean;
  toGifts: () => void;
}) {
  const playing = game.phase === "playing" || game.phase === "finalRound";
  const kind = !playing ? null : myTurn ? "turn" : onDeck ? "deck" : soon ? "soon" : null;
  const was = useRef(kind);
  useEffect(() => {
    const before = was.current;
    was.current = kind;
    // Only On Deck and the Turn itself buzz: a buzz for the heads-up too would be three a Turn.
    if (kind === null || kind === "soon" || kind === before) return;
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
    try {
      navigator.vibrate(kind === "turn" ? [120, 60, 120] : 100);
    } catch {
      // A phone that refuses to buzz still shows the banner.
    }
  }, [kind]);
  if (kind === null) return null;
  return (
    <section role="status" aria-live="polite" aria-label="Your turn" className={`turn-banner ${kind}`}>
      <p>
        {kind === "turn"
          ? "🎉 It's your turn! Look up and pick a gift."
          : kind === "deck"
            ? "🔔 Heads up — you're On Deck! Get ready to pick next."
            : "⏳ You're up soon, after the next turn. Start thinking about your gift."}
      </p>
      {!onGifts && (
        <button type="button" onClick={toGifts}>
          Go to Gifts
        </button>
      )}
    </section>
  );
}

export function StatusBar({ game, mine }: { game: GameView; mine: boolean }) {
  const names = (ids: string[]) => ids.map((id) => game.players.find((p) => p.id === id)?.name ?? "?").join(", ") || "nobody";
  const final = game.phase === "finalRound" ? "Final Round · " : "";
  const line = deckLine(game);
  const then = line.later.length > 0 && (
    <>
      {" "}
      · <span className="muted">then</span> <strong>{names(line.later)}</strong>
    </>
  );
  let body: ReactNode;
  if (game.phase === "setup" && game.checkIn.open) {
    body = (
      <p>
        Checking in · {game.players.length - game.checkIn.waiting.length} of {game.players.length} so far
      </p>
    );
  } else if (game.phase === "setup") {
    body = (
      <p>
        Waiting for the Host to start · {game.players.length} {game.players.length === 1 ? "player" : "players"} so far
      </p>
    );
  } else if (game.phase === "ended") {
    body = <p>Game over</p>;
  } else if (game.settings.activeSlots <= 2) {
    body = (
      <p>
        {final}Up now: <strong>{names(game.active)}</strong> · On deck <span className="muted">(up next)</span>: <strong>{names(line.next)}</strong>
        {then}
      </p>
    );
  } else {
    body = (
      <>
        <p>
          {final}Up now: <strong>{names(game.active)}</strong>
        </p>
        <p>
          On deck <span className="muted">(up next)</span>: <strong>{names(line.next)}</strong>
          {then}
        </p>
      </>
    );
  }
  return (
    <section role="status" aria-label="Who's up" className={mine ? "statusbar mine" : "statusbar"}>
      {body}
    </section>
  );
}

/**
 * In a Self sign-up Game: sign in if need be (the emailed link comes back here), then join as a Player by name.
 * Joining after the start is fine: they're a Late Arrival, waiting to be called like anyone not yet called.
 * On the Host console (`host`) it's worded as optional: running the Game doesn't make the Host a Player.
 */
export function JoinPanel({ game, onJoined, host = false }: { game: GameView; onJoined: (game: SharedGame, viewer: Partial<Viewer>) => void; host?: boolean }) {
  const api = useApi();
  const gameId = game.id;
  const { pathname } = useLocation();
  const signedIn = useSignedIn();
  const [name, setName] = useState(() => api.guestName());
  const [gift, setGift] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !gift) return;
    const result = await api.join(gameId, trimmed);
    if (result.ok) {
      api.setGuestName(trimmed);
      // Under Approve names they play as "New player" until it's approved; their phone says so.
      const shown = result.game.players.find((p) => p.id === result.me.playerId)?.name ?? null;
      onJoined(result.game, { me: result.me, myName: { name: shown, locked: false, pending: shown === trimmed ? null : trimmed } });
    }
    else setError(result.message.endsWith(".") ? result.message : `${result.message}.`);
  }

  return (
    <section className="card" aria-label="Play in this Game">
      {signedIn === "loading" ? (
        <p className="muted">Loading…</p>
      ) : !signedIn ? (
        <SignInForm next={pathname} heading="Playing? Sign in first" />
      ) : (
        <form className="stack" onSubmit={join}>
          <h2>{host ? "Bringing a gift too? Add yourself as a Player" : "Playing in this Game?"}</h2>
          <label htmlFor="my-name">Your name, as everyone will see it</label>
          <input id="my-name" autoComplete="given-name" autoCapitalize="words" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          <GiftPromise game={game} checked={gift} onChange={setGift} />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={!name.trim() || !gift}>
            {host ? "🎁 Add me as a Player" : "🎁 Join as a Player"}
          </button>
        </form>
      )}
    </section>
  );
}
