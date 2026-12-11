import { useWatchers, Watching } from "./Watching.js";
import { GiftFilter, matchesFilter } from "./GiftFilter.js";
import { Pacing } from "./Pacing.js";
import { Reconnecting } from "./Reconnecting.js";
import { CallNextButton, CallNextHint, canCallNext, CheckInAsk, CheckInList, LeavePlayers, LeftPanel, SkipButton, StartControls } from "./CheckIn.js";
import { aboutGift, GiftPitch } from "./Pitch.js";
import { LAPTOP_WIDE } from "./screen-size.js";
import { MyName, NamesToApprove, RenameButton } from "./Rename.js";
import { StaffMark, useStaff } from "./Cohosts.js";
import { GuestMarksLegend, PlayerEmail, SendInvitations, useGuestList } from "./GuestList.js";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router";
import type { Command } from "@elephant/rules";
import type { CommandResult, GameView, Post, SharedGame, Viewer } from "./api.js";
import { useApi } from "./ApiContext.js";
import { Countdown } from "./Countdown.js";
import { LaptopConsole } from "./LaptopConsole.js";
import { Composer, Feed, PostPhoto, useFeed } from "./Feed.js";
import { SignInForm, useSignedIn } from "./SignIn.js";
import { ThemeLogo, useTheme } from "./theme.js";
import { useLiveGame } from "./useLiveGame.js";
import { RosterPaste } from "./RosterPaste.js";
import { ScreenSwitch } from "./WatchScreen.js";
import { VotePanel } from "./Vote.js";
import { FeedbackCard } from "./Feedback.js";
import { HighlightsLink } from "./HighlightsPage.js";
import { BeforeTheParty } from "./HostTips.js";
import { UndoButton } from "./Undo.js";
import { AskingToPlayPanel, AskToPlay, CopyInvitation, GiftPromise, knownIn, useWatching, useWelcomeReturn, Welcome, WelcomeForm, WhenWhere } from "./Welcome.js";
import { GiftPostsViewer, showGift } from "./GiftPosts.js";
import { GiftJourney, journeyLine } from "./GiftJourney.js";
import { DemoHint } from "./Demo.js";
import { InviteQr } from "./InviteQr.js";

/** `gameId`: the Game to show, when it isn't the one in the address (the front page's sample phone). */
export function GamePage({ gameId }: { gameId?: string } = {}) {
  const api = useApi();
  const { id: inAddress = "" } = useParams();
  const id = gameId ?? inAddress;
  const [game, accept, feedChanges, staffChanges, connection] = useLiveGame(id);
  const staffRole = useStaff(game, staffChanges);
  const guestList = useGuestList(game, staffChanges);
  const watchers = useWatchers(game, staffChanges);
  const guestOf = (playerId: string) => guestList.find((e) => e.playerId === playerId);
  const [error, setError] = useState<string | null>(null);
  // The Game's QR code over a Host's phone console, for someone in the room to scan.
  const [showingQr, setShowingQr] = useState(false);
  const stars = useStars(id);
  const [posts, reloadFeed] = useFeed(id, feedChanges);
  const wide = useWideScreen();
  const signedIn = useSignedIn();
  const finishing = useWelcomeReturn(game, signedIn);
  useTheme(game && game !== "loading" ? game.theme : undefined);

  if (game === "loading") return <p className="muted">Loading…</p>;
  if (!game) return <p className="error">There's no Game at this link. Check it with your Host.</p>;

  const runs = game.role !== null;
  const joinOffered = !game.me && game.rosterMode === "self" && game.phase !== "ended";
  const nameOf = (playerId: string) => game.players.find((p) => p.id === playerId)?.name ?? "?";

  async function send(command: Command) {
    if (game === "loading" || !game) return;
    shown(await api.command(game.id, command));
  }
  /** In a Game made for later: check-in opens, as people arrive, before the start. */
  async function openCheckIn() {
    if (game === "loading" || !game) return;
    shown(await api.openCheckIn(game.id));
  }
  function shown(result: CommandResult) {
    if (result.ok) {
      accept(result.game);
      setError(null);
    } else {
      setError(plainWords(result));
    }
  }

  const players = (
    <section className="card">
      <h2>Players ({game.players.length})</h2>
      {game.players.length === 0 ? (
        <p className="muted">No players yet.</p>
      ) : (
        <ol className="roster" aria-label="Players">
          {game.players.map((p) => (
            <li key={p.id}>
              <span data-name>{p.name}</span> <StaffMark role={staffRole(p.id)} />
              {runs && <RenameButton gameId={game.id} who={{ playerId: p.id }} name={p.name} />}
              {runs && <PlayerEmail gameId={game.id} playerId={p.id} name={p.name} entry={guestOf(p.id)} />}
              {runs && game.phase === "setup" && (
                <button className="link" aria-label={`Remove ${p.name}`} onClick={() => send({ type: "RemovePlayer", playerId: p.id })}>
                  Remove
                </button>
              )}
              {runs && canCallNext(game, p.id) && <CallNextButton game={game} playerId={p.id} name={p.name} send={send} />}
            </li>
          ))}
        </ol>
      )}
      {runs && game.phase === "playing" && game.players.some((p) => canCallNext(game, p.id)) && <CallNextHint />}
      {runs && game.players.some((p) => guestOf(p.id)) && <GuestMarksLegend />}
      {runs && <Watching game={game} watchers={watchers} />}
      {runs && game.phase !== "ended" && <AddPlayer onAdd={(name) => send({ type: "AddPlayer", playerId: crypto.randomUUID(), name })} />}
      {runs && game.phase === "setup" && <RosterPaste gameId={game.id} roster={game.players.map((p) => p.name)} onAdd={(name) => send({ type: "AddPlayer", playerId: crypto.randomUUID(), name })} />}
      {runs && <SendInvitations game={game} list={guestList} />}
      {runs && <CheckInList game={game} send={send} />}
      {runs && game.phase === "setup" && (
        <>
          <StartControls game={game} send={send} openCheckIn={openCheckIn} />
          <p className="playbook-nudge">
            📖 Before the party: the <Link to="/guide">Host's Guide</Link> explains how it all works.
          </p>
        </>
      )}
    </section>
  );

  const status =
    game.phase === "ended" ? (
    <section className="card">
      <h2>Game over</h2>
      <p className="muted">Here's who went home with what.</p>
    </section>
  ) : (
    game.phase !== "setup" && (
      <section className="card" aria-live="polite">
        {game.phase === "finalRound" && <h2>Final Round</h2>}
        <p>
          Up now: <strong>{game.active.map(nameOf).join(", ") || "nobody"}</strong>
        </p>
        <p>
          On deck:{" "}
          {game.onDeck.length === 0 ? (
            <strong>nobody</strong>
          ) : (
            game.onDeck.map((playerId, i) => (
              <span key={playerId}>
                {i > 0 && ", "}
                <strong>{nameOf(playerId)}</strong>
                {runs && (
                  <>
                    {" "}
                    <StaffMark role={staffRole(playerId)} />
                  </>
                )}
              </span>
            ))
          )}
        </p>
        {game.phase === "finalRound" && (
          <p className="muted">
            {game.leftoverGifts} unopened {game.leftoverGifts === 1 ? "gift" : "gifts"} left
          </p>
        )}
        {runs && (
          <UndoButton game={game} onUndo={() => void send({ type: "Undo" })} />
        )}
      </section>
    )
  );

  // Someone who doesn't run the Game is on their phone: one panel at a time, picked from a tab bar.
  if (!runs) {
    return (
      <>
      <Reconnecting connection={connection} />
      <GuestView
        game={game}
        accept={accept}
        posts={posts}
        reloadFeed={reloadFeed}
        stars={stars}
        joinOffered={joinOffered}
        players={players}
        signedIn={signedIn}
        welcome={gameId === undefined && !finishing}
      />
      </>
    );
  }

  // A Host on a laptop gets v1's two-column console; on a phone, the single column below.
  if (wide) {
    return (
      <>
      <Reconnecting connection={connection} />
      <DemoHint game={game} />
      <NamesToApprove game={game} changes={staffChanges} />
      <AskingToPlayPanel game={game} changes={staffChanges} />
      <LeftPanel game={game} changes={staffChanges} />
      <LaptopConsole
        game={game}
        send={send}
        openCheckIn={openCheckIn}
        error={error}
        accept={accept}
        posts={posts}
        reloadFeed={reloadFeed}
        staffRole={staffRole}
        guestOf={guestOf}
        guestList={guestList}
        watchers={watchers}
        resetTimer={async (playerId) => {
          const next = await api.resetTimer(game.id, playerId);
          if (next) accept(next);
        }}
        joinPanel={game.me ? <p className="you">You're playing as {nameOf(game.me.playerId)}</p> : joinOffered && <JoinPanel game={game} onJoined={accept} host />}
        finalRoundPanel={game.phase === "playing" && game.active.length === 0 && game.gifts.length > 0 && <FinalRoundPanel game={game} send={send} />}
      />
      </>
    );
  }

  return (
    <div className="stack">
      <Reconnecting connection={connection} />
      {showingQr && game.phase !== "ended" && <InviteQr game={game} accept={accept} onClose={() => setShowingQr(false)} />}
      <DemoHint game={game} />
      <section className="card">
        <ThemeLogo theme={game.theme} />
        <p className="eyebrow">Host console</p>
        <h2>{game.name}</h2>
        {game.tagline && <p className="game-tagline">{game.tagline}</p>}
        <Settings game={game} />
        <nav className="console-links" aria-label="This Game">
          {/* A new tab, to drag onto the TV; it's read-only, for everyone to watch. */}
          <a href={`/games/${game.id}/screen`} target="_blank" rel="noopener">
            📺 Open the scoreboard
          </a>
          <ScreenSwitch game={game} />
          {/* What the QR code opens: guests follow along and join from it. Copy it to send ahead of time. */}
          <span className="inline">
            <Link to={`/games/${game.id}`}>🔗 Link for guests</Link>
            <CopyLink path={`/games/${game.id}`} />
            <CopyInvitation game={game} className="link" />
          </span>
          {game.phase !== "ended" && (
            <button className="link" onClick={() => setShowingQr(true)}>
              🔳 Show QR code
            </button>
          )}
          <Link to={`/games/${game.id}/settings`}>⚙ Settings</Link>
          {game.role === "host" && <Link to={`/games/${game.id}/cohosts`}>🛡 Co-hosts</Link>}
          {/* Not inside the demo view itself, which shows this console in a frame. */}
          {game.demo && window.self === window.top && <Link to={`/games/${game.id}/demo`}>🖥 Demo view</Link>}
        </nav>
      </section>

      {game.me ? (
        <p className="card you">You're playing as {nameOf(game.me.playerId)}</p>
      ) : (
        joinOffered && <JoinPanel game={game} onJoined={accept} host />
      )}
      <NamesToApprove game={game} changes={staffChanges} />
      <AskingToPlayPanel game={game} changes={staffChanges} />
      <LeftPanel game={game} changes={staffChanges} />
      <BeforeTheParty game={game} />

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {game.phase === "setup" && players}

      <Pacing game={game} />
      {status}

      {runs &&
        (game.phase === "playing" || game.phase === "finalRound") &&
        game.active.map((playerId) => (
          <Turn
            key={playerId}
            game={game}
            playerId={playerId}
            staff={staffRole(playerId)}
            send={send}
            resetTimer={async () => {
              const next = await api.resetTimer(game.id, playerId);
              if (next) accept(next);
            }}
          />
        ))}

      {runs && game.phase === "playing" && game.active.length === 0 && game.gifts.length > 0 && (
        <FinalRoundPanel game={game} send={send} />
      )}

      {game.phase === "ended" && <HighlightsLink game={game} />}
      {game.phase === "ended" && <VotePanel game={game} accept={accept} />}
      {game.phase === "ended" && <FeedbackCard game={game} />}

      {game.gifts.length > 0 && (
        <Gifts
          game={game}
          stars={stars}
          posts={posts}
          reload={reloadFeed}
          onEdit={runs ? (giftId, { name, description }) => send({ type: "DescribeGift", giftId, name, description }) : undefined}
        />
      )}

      <Feed game={game} posts={posts} reload={reloadFeed} offerSignIn={!joinOffered} />


      {game.phase !== "setup" && players}
    </div>
  );
}

type GuestTab = "gifts" | "you" | "feed" | "post" | "invite";
const guestTabs: { id: GuestTab; icon: string; label: string }[] = [
  { id: "gifts", icon: "🎁", label: "Gifts" },
  { id: "you", icon: "👤", label: "You" },
  { id: "feed", icon: "💬", label: "Chat" },
  { id: "post", icon: "📷", label: "Post" },
  // The Game's QR code, for someone else in the room to scan from this phone. Gone once the Game is over.
  { id: "invite", icon: "🔳", label: "Invite" },
];

/**
 * A guest's phone (anyone who doesn't run the Game): who's up in a bar pinned to the top, the Gifts first, and a tab
 * bar, always in reach at the bottom, for themselves, the Feed and posting. The Feed's newest Post is at the top.
 */
function GuestView({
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
  const onDeck = myId !== undefined && game.onDeck.includes(myId);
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

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="stack">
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
              <button className="secondary" onClick={() => setTab("you")}>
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
        {tab === "you" && (
          <>
            {myTurn && <p className="card your-turn">It's your turn!</p>}
            {myName ? (
              <section className="card you" aria-label="You">
                <p>You're playing as {myName}</p>
                <MyName game={game} onChanged={(myName) => accept(null, { myName })} />
                {onDeck && <p>You're on deck: get ready!</p>}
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
                Write a Post
              </button>
            )}
            <Feed
              game={game}
              posts={posts}
              reload={reloadFeed}
              offerSignIn={false}
              composer={false}
              onJoinIn={() => {
                setTab("you");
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
              <Composer
                game={game}
                offerSignIn
                onPosted={() => {
                  reloadFeed();
                  setTab("feed");
                }}
              />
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
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            className={t.id === "you" && myTurn ? "alert" : undefined}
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
    </div>
  );
}

/** When a Post last reached the top of the Feed: when posted, or when its Pitch was sent again. */
const postedAt = (p: Post) => p.bumpedAt ?? p.createdAt;

/**
 * How many Posts others made since this phone last had the Feed open: the bubble on the Feed tab, so a guest who's
 * busy on the Gifts sees the Feed is lively without anything pushed in front of them. Remembered per Game on this
 * phone (a reload doesn't reset it); a Pitch sent to the top again counts as new.
 */
function useUnreadPosts(gameId: string, posts: Post[], looking: boolean): number {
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
function TurnBanner({
  game,
  myTurn,
  onDeck,
  onGifts,
  toGifts,
}: {
  game: GameView;
  myTurn: boolean;
  onDeck: boolean;
  onGifts: boolean;
  toGifts: () => void;
}) {
  const playing = game.phase === "playing" || game.phase === "finalRound";
  const kind = !playing ? null : myTurn ? "turn" : onDeck ? "deck" : null;
  const was = useRef(kind);
  useEffect(() => {
    const before = was.current;
    was.current = kind;
    if (kind === null || kind === before) return;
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
      <p>{kind === "turn" ? "🎉 It's your turn! Look up and pick a gift." : "🔔 Heads up — you're On Deck! Get ready to pick next."}</p>
      {!onGifts && (
        <button type="button" onClick={toGifts}>
          Go to Gifts
        </button>
      )}
    </section>
  );
}

function StatusBar({ game, mine }: { game: GameView; mine: boolean }) {
  const names = (ids: string[]) => ids.map((id) => game.players.find((p) => p.id === id)?.name ?? "?").join(", ") || "nobody";
  const final = game.phase === "finalRound" ? "Final Round · " : "";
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
        {final}Up now: <strong>{names(game.active)}</strong> · On deck <span className="muted">(up next)</span>: <strong>{names(game.onDeck)}</strong>
      </p>
    );
  } else {
    body = (
      <>
        <p>
          {final}Up now: <strong>{names(game.active)}</strong>
        </p>
        <p>
          On deck <span className="muted">(up next)</span>: <strong>{names(game.onDeck)}</strong>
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
function JoinPanel({ game, onJoined, host = false }: { game: GameView; onJoined: (game: SharedGame, viewer: Partial<Viewer>) => void; host?: boolean }) {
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

/** Offered once every Turn is done. The Final Round isn't mentioned before then. */
function FinalRoundPanel({ game, send }: { game: GameView; send: (c: Command) => Promise<void> }) {
  const holders = game.players.filter((p) => game.gifts.some((g) => g.holderId === p.id)).length;
  const [finalists, setFinalists] = useState(String(holders));
  const [leftovers, setLeftovers] = useState("0");

  function submit(e: FormEvent) {
    e.preventDefault();
    void send({ type: "StartFinalRound", finalists: Number(finalists), leftoverGifts: Number(leftovers) });
  }

  return (
    <section className="card" aria-label="Final Round">
      <form className="stack" onSubmit={submit}>
        <h2>Ready for the Final Round?</h2>
        <p className="muted">Everyone has a Gift. Players get a last chance, one at a time, in the order they were drawn.</p>
        <label htmlFor="finalists">How many Players get a final chance?</label>
        <input id="finalists" type="number" inputMode="numeric" min={0} max={holders} required value={finalists} onChange={(e) => setFinalists(e.target.value)} />
        <label htmlFor="leftovers">How many unopened Gifts are left on the table?</label>
        <input id="leftovers" type="number" inputMode="numeric" min={0} max={200} required value={leftovers} onChange={(e) => setLeftovers(e.target.value)} />
        <button type="submit">Start the Final Round</button>
      </form>
    </section>
  );
}

/** Whether the screen is laptop-wide (the two-column Host console); follows the window as it's resized. */
function useWideScreen(): boolean {
  const [wide, setWide] = useState(() => (typeof window.matchMedia === "function" ? window.matchMedia(LAPTOP_WIDE).matches : false));
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(LAPTOP_WIDE);
    const changed = () => setWide(query.matches);
    query.addEventListener?.("change", changed);
    // The window can change between the first render and here (the guided tour widens its console frame as it loads),
    // and that change fires no event for a listener added after it: look again now.
    changed();
    return () => query.removeEventListener?.("change", changed);
  }, []);
  return wide;
}

/** Copies a page of this app's full address, to paste into an email or a text. */
function CopyLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  if (typeof navigator === "undefined" || !navigator.clipboard) return null;
  return (
    <button
      className="link"
      onClick={() => {
        void navigator.clipboard.writeText(`${window.location.origin}${path}`).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? "Copied!" : "Copy"}
    </button>
  );
}

/** The rules' own messages are already plain; a couple read better reworded for a Host mid-party. */
function plainWords(result: Extract<CommandResult, { ok: false }>): string {
  switch (result.code) {
    case "NoTakeBacks":
      return "No take-backs: a Player can't steal back the Gift that was just taken from them.";
    case "GiftNotOpened":
      return "That Gift hasn't been opened yet.";
    default:
      return result.message.endsWith(".") ? result.message : `${result.message}.`;
  }
}

/** One active Player's Turn: open a Gift, steal one, or skip them. In the Final Round: keep, steal, or take. */
function Turn({
  game,
  playerId,
  staff,
  send,
  resetTimer,
}: {
  game: GameView;
  playerId: string;
  /** Set when this Player is the Host or a Co-host, who'll be busy opening: someone else enters the turn. */
  staff?: "host" | "cohost" | undefined;
  send: (c: Command) => Promise<void>;
  resetTimer: () => Promise<void>;
}) {
  const name = game.players.find((p) => p.id === playerId)?.name ?? "?";
  const [gift, setGift] = useState("");
  const holderName = (id: string | null) => game.players.find((p) => p.id === id)?.name ?? "?";
  const final = game.phase === "finalRound";
  const held = game.gifts.find((g) => g.holderId === playerId);
  const stealable = game.gifts.filter((g) => g.holderId !== null && g.holderId !== playerId && !g.frozen);
  const onTable = game.gifts.filter((g) => g.holderId === null);
  /** The Gift No Take-Backs keeps this Player from stealing straight back, if they're a Victim: shown, not offered. */
  const takenBack = game.takenFrom[playerId];
  // In a big swap the list gets long: a filter, by Gift or holder, once there are more than a handful.
  const [filter, setFilter] = useState("");
  const filtering = stealable.length > 6;
  const shown = filtering ? stealable.filter((g) => matchesFilter(filter, g.name, holderName(g.holderId))) : stealable;
  const canOpen = !final || game.leftoverGifts > 0;

  async function open(e: FormEvent) {
    e.preventDefault();
    const trimmed = gift.trim();
    if (!trimmed) return;
    setGift("");
    await send({ type: "OpenGift", playerId, giftId: crypto.randomUUID(), name: trimmed });
  }

  return (
    <section className="card turn" aria-label={final ? `${name}'s final turn` : `${name}'s turn`}>
      <div className="turn-head">
        <h2>{final ? `${name}'s final turn` : `${name}'s turn`}</h2>
        <Countdown game={game} playerId={playerId} name={name} />
      </div>
      {staff && (
        <p className="staff-note">
          <StaffMark role={staff} /> {name} is {staff === "host" ? "the Host" : "a Co-host"}: enter this turn for them.
        </p>
      )}
      {final && held && (
        <>
          <button onClick={() => send({ type: "KeepGift", playerId })}>Keep {held.name}</button>
          <p className="muted">Or put {held.name} back on the table, then open, take or steal a Gift:</p>
        </>
      )}
      {canOpen && (
        <form className="inline" onSubmit={open}>
          <label htmlFor={`gift-${playerId}`} className="visually-hidden">
            What's in {name}'s gift?
          </label>
          <input
            id={`gift-${playerId}`}
            placeholder={`What's in ${name}'s gift?`}
            autoComplete="off"
            maxLength={100}
            value={gift}
            onChange={(e) => setGift(e.target.value)}
          />
          <button type="submit" disabled={!gift.trim()}>
            Open gift
          </button>
        </form>
      )}
      {canOpen && !gift.trim() && (
        <button className="secondary" onClick={() => send({ type: "OpenGift", playerId, giftId: crypto.randomUUID(), name: "" })}>
          ⏩ Opened: name it later
        </button>
      )}
      {onTable.length > 0 && (
        <div className="steals">
          <p className="muted">On the table:</p>
          {onTable.map((g) => (
            <button key={g.id} className="secondary" onClick={() => send({ type: "TakeReturnedGift", playerId, giftId: g.id })}>
              Take {g.name}
            </button>
          ))}
        </div>
      )}
      {stealable.length > 0 && (
        <div className="steals">
          <p className="muted">Or steal:</p>
          {filtering && <GiftFilter value={filter} onChange={setFilter} />}
          {shown.map((g) =>
            g.id === takenBack ? (
              <button key={g.id} className="secondary" disabled title={`${name} can't steal back the Gift just taken from them`}>
                Steal {g.name} from {holderName(g.holderId)} <span className="badge">No take-backs</span>
              </button>
            ) : (
              <button key={g.id} className="secondary" onClick={() => send({ type: "Steal", playerId, giftId: g.id })}>
                Steal {g.name} from {holderName(g.holderId)}
              </button>
            ),
          )}
          {shown.length === 0 && <p className="muted">No gifts match.</p>}
        </div>
      )}
      <div className="inline">
        {!final && (
          <SkipButton game={game} playerId={playerId} name={name} send={send} className="link">
            Skip {name}
          </SkipButton>
        )}
        {game.clock.turnSeconds > 0 && (
          <button className="link" aria-label={`Reset ${name}'s timer`} onClick={() => void resetTimer()}>
            Reset timer
          </button>
        )}
      </div>
    </section>
  );
}

/** This device's Stars for a Game: kept on the device, never sent anywhere. */
function useStars(gameId: string): Stars {
  const api = useApi();
  const [starred, setStarred] = useState(() => new Set(api.stars(gameId)));
  return {
    starred,
    toggle(giftId) {
      const next = new Set(starred);
      if (!next.delete(giftId)) next.add(giftId);
      setStarred(next);
      api.setStars(gameId, [...next]);
    },
  };
}

interface Stars {
  starred: ReadonlySet<string>;
  toggle: (giftId: string) => void;
}

/**
 * The Gifts in the order they were opened, or A–Z by Gift or by holder; with `stars`, Starred ones come first and
 * each has a Star button.
 * With `posts`, each Gift shows its newest Post and Photo, and a count that opens them all. With `reload`, anyone
 * who can post can add a Photo right from a Gift. With `onEdit` (for the Host), each Gift can be corrected in place.
 */
export function Gifts({
  game,
  stars,
  posts = [],
  reload,
  onEdit,
}: {
  game: GameView;
  stars?: Stars;
  posts?: Post[];
  reload?: () => void;
  onEdit?: ((giftId: string, gift: { name: string; description: string }) => Promise<void>) | undefined;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const signedIn = useSignedIn() === true;
  const canAdd = reload !== undefined && signedIn && game.phase !== "ended" && game.moderation !== "paused" && !game.muted;
  // Newest first, as in the Feed.
  const about = (giftId: string) => aboutGift(posts, giftId).filter((p) => p.status === "visible");
  const viewed = game.gifts.find((g) => g.id === viewing);
  const holderName = (id: string | null) => (id === null ? "on the table" : (game.players.find((p) => p.id === id)?.name ?? "?"));
  const isStarred = (giftId: string) => stars?.starred.has(giftId) ?? false;
  // In a big Game there are often two of the same Gift, and people look for what a friend has: so A–Z by Gift, or
  // by holder (Gifts on the table last), as well as the order they were opened.
  const [order, setOrder] = useState<"opened" | "gift" | "holder">("opened");
  const az = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
  const holderKey = (id: string | null) => (id === null ? null : (game.players.find((p) => p.id === id)?.name ?? "?"));
  const sorted =
    order === "gift"
      ? [...game.gifts].sort((a, b) => az(a.name, b.name) || az(holderKey(a.holderId) ?? "", holderKey(b.holderId) ?? ""))
      : order === "holder"
        ? [...game.gifts].sort((a, b) => {
            const [ha, hb] = [holderKey(a.holderId), holderKey(b.holderId)];
            return (ha === null ? 1 : 0) - (hb === null ? 1 : 0) || az(ha ?? "", hb ?? "") || az(a.name, b.name);
          })
        : game.gifts;
  const playing = game.phase === "playing" || game.phase === "finalRound";
  // During play a Starred Gift that's Frozen can't be stolen any more: it gives up its place at the top to those that
  // still can, keeping its Star. Once the Game is over, Starred Gifts are all simply at the top.
  const floats = (g: GameView["gifts"][number]) => isStarred(g.id) && !(playing && g.frozen);
  const ordered = [...sorted.filter(floats), ...sorted.filter((g) => !floats(g))];
  // Late in a big swap the list fills with Frozen Gifts nobody can steal: a guest may hide them while it's under way.
  const frozenCount = playing ? game.gifts.filter((g) => g.frozen).length : 0;
  const [hidingFrozen, setHidingFrozen] = useState(false);
  const hiding = hidingFrozen && frozenCount > 0;
  // And with many Gifts, a box to find one, or what a friend has.
  const [query, setQuery] = useState("");
  const searching = game.gifts.length > 10;
  const shown = ordered.filter(
    (g) => !(hiding && g.frozen) && (!searching || matchesFilter(query, g.name, g.holderId === null ? "" : (holderKey(g.holderId) ?? ""))),
  );
  return (
    <section className="card">
      <h2>Gifts</h2>
      {searching && <GiftFilter value={query} onChange={setQuery} />}
      {(game.gifts.length > 3 || frozenCount > 0) && (
        <div className="gift-order" role="group" aria-label="Sort the Gifts">
          {game.gifts.length > 3 && <span className="muted">Sort:</span>}
          {(
            [
              ["opened", "Opened"],
              ["gift", "Gift A–Z"],
              ["holder", "Holder A–Z"],
            ] as const
          ).map(([value, label]) => (
            game.gifts.length > 3 && (
              <button key={value} type="button" className="toggle" aria-pressed={order === value} onClick={() => setOrder(value)}>
                {label}
              </button>
            )
          ))}
          {frozenCount > 0 && (
            <button type="button" className="toggle chip-toggle" aria-pressed={hiding} onClick={() => setHidingFrozen(!hiding)}>
              Hide Frozen ({frozenCount})
            </button>
          )}
        </div>
      )}
      {shown.length === 0 &&
        (searching && query.trim() !== "" ? (
          <p className="muted">No gifts match.</p>
        ) : (
          hiding && <p className="muted">All opened gifts are Frozen.</p>
        ))}
      <ul className="gifts" aria-label="Gifts">
        {shown.map((g) => (
          <li key={g.id} id={`gift-${g.id}`} tabIndex={-1} aria-label={g.name} className={isStarred(g.id) ? "starred" : undefined}>
            {stars && (
              <button className="star" aria-label={`Star ${g.name}`} aria-pressed={isStarred(g.id)} onClick={() => stars.toggle(g.id)}>
                {isStarred(g.id) ? "★" : "☆"}
              </button>
            )}
            <span className="gift-name">
              <strong>{g.name}</strong> — {holderName(g.holderId)}
              {!g.named && !onEdit && <span className="muted"> (details coming)</span>}
              {onEdit && editing !== g.id && (g.named ? (
                <button className="link" aria-label={`Edit ${g.name}`} onClick={() => setEditing(g.id)}>
                  Edit
                </button>
              ) : (
                <button className="needs-name" aria-label={`What is ${g.name}?`} onClick={() => setEditing(g.id)}>
                  ✏️ What is it?
                </button>
              ))}
              {g.description && editing !== g.id && <span className="gift-desc">{g.description}</span>}
              <GiftJourney game={game} gift={g} />
              {onEdit && editing === g.id && (
                <EditGift
                  gift={g.named ? g : { ...g, name: "" }}
                  label={`Edit ${g.name}`}
                  onCancel={() => setEditing(null)}
                  onSave={async (change) => {
                    setEditing(null);
                    await onEdit(g.id, change);
                  }}
                />
              )}
              <GiftPitch game={game} gift={g} posts={posts} reload={reload} />
              <GiftNewest posts={about(g.id)} giftName={g.name} onOpen={() => setViewing(g.id)} />
              {canAdd && adding !== g.id && (
                <button type="button" className="link" aria-label={`Add a photo of ${g.name}`} onClick={() => setAdding(g.id)}>
                  📷 Add a photo
                </button>
              )}
              {canAdd && adding === g.id && (
                <>
                  <Composer
                    game={game}
                    gift={g}
                    offerSignIn={false}
                    onPosted={() => {
                      setAdding(null);
                      reload();
                    }}
                  />
                  <button type="button" className="link" onClick={() => setAdding(null)}>
                    Cancel
                  </button>
                </>
              )}
            </span>
            <span className="muted">
              {g.steals > 0 && `${g.steals} ${g.steals === 1 ? "steal" : "steals"}`}
              {g.frozen && (
                <span className="badge" title="Stolen as many times as the rules allow: it stays put">
                  Frozen <span className="badge-gloss">(can't be stolen again)</span>
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {viewed && <GiftPostsViewer giftName={viewed.name} journey={journeyLine(game, viewed)} posts={about(viewed.id)} onClose={() => setViewing(null)} />}
    </section>
  );
}

/** Under a Gift: its newest Post's words and newest Photo, and how many Posts there are, which opens them all. */
function GiftNewest({ posts, giftName, onOpen }: { posts: Post[]; giftName: string; onOpen: () => void }) {
  const newest = posts[0];
  const photo = posts.find((p) => p.photo);
  if (!newest) return null;
  return (
    <span className="gift-post">
      {newest.author}
      {newest.text && `: ${newest.text}`}
      <span className="gift-post-row">
        {photo && (
          <button type="button" className="gift-thumb" aria-label={`See the posts about ${giftName}`} onClick={onOpen}>
            <PostPhoto post={photo} className="gift-photo" />
          </button>
        )}
        {posts.length > 1 && (
          <button type="button" className="secondary gift-count" aria-label={`See all ${posts.length} posts about ${giftName}`} onClick={onOpen}>
            📷 {posts.length}
          </button>
        )}
      </span>
    </span>
  );
}

/** The Host's correction to a Gift's name, or the details they add, inline on the phone. */
function EditGift({
  gift,
  label,
  onSave,
  onCancel,
}: {
  gift: { id: string; name: string; description: string };
  label: string;
  onSave: (gift: { name: string; description: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(gift.name);
  const [description, setDescription] = useState(gift.description);
  return (
    <form
      className="stack edit-gift"
      aria-label={label}
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) void onSave({ name: name.trim(), description: description.trim() });
      }}
    >
      <label htmlFor={`gift-name-${gift.id}`}>What's inside?</label>
      <input id={`gift-name-${gift.id}`} autoFocus autoComplete="off" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor={`gift-desc-${gift.id}`}>Details (optional)</label>
      <input id={`gift-desc-${gift.id}`} autoComplete="off" maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
      <div className="inline">
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" disabled={!name.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}

function Settings({ game }: { game: GameView }) {
  const { activeSlots, maxSteals } = game.settings;
  return (
    <p className="muted">
      {activeSlots === 1 ? "1 player takes a turn at once" : `${activeSlots} players take a turn at once`} ·{" "}
      {maxSteals === 0 ? "no steals" : `Gifts are frozen after ${maxSteals} ${maxSteals === 1 ? "steal" : "steals"}`} ·{" "}
      {game.rosterMode === "self" ? "Players can sign up on their phones" : "the Host enters the Players"}
    </p>
  );
}

/** Quick entry: the box clears and keeps focus, so the Host can type the next name straight away. */
function AddPlayer({ onAdd }: { onAdd: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setName("");
    input.current?.focus();
    await onAdd(trimmed);
  }

  return (
    <form className="inline" onSubmit={submit}>
      <label htmlFor="player-name" className="visually-hidden">
        Player's name
      </label>
      <input
        id="player-name"
        ref={input}
        placeholder="Player's name"
        autoComplete="off"
        autoCapitalize="words"
        maxLength={100}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" disabled={!name.trim()}>
        Add player
      </button>
    </form>
  );
}
