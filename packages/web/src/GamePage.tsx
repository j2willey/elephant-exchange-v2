import { Headcount, useWatchers, Watching } from "./Watching.js";
import { Pacing } from "./Pacing.js";
import { Reconnecting } from "./Reconnecting.js";
import { StaffOffline } from "./Offline.js";
import { CallNextButton, CallNextHint, canCallNext, canMarkGone, CheckInList, GoneButton, GoneMark, LeftPanel, NotCheckedInNote, NotCheckedInMark, StartControls } from "./CheckIn.js";
import { LAPTOP_WIDE } from "./screen-size.js";
import { NamesToApprove, RenameButton } from "./Rename.js";
import { StaffMark, useStaff } from "./Cohosts.js";
import { GuestMarksLegend, PlayerEmail, SendInvitations, useGuestList } from "./GuestList.js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import type { Command } from "@elephant/rules";
import { UNREACHABLE, type CommandResult, type GameView } from "./api.js";
import { useApi } from "./ApiContext.js";
import { LaptopConsole } from "./LaptopConsole.js";
import { Feed, useFeed } from "./Feed.js";
import { useSignedIn } from "./SignIn.js";
import { ThemeLogo, useTheme } from "./theme.js";
import { useLiveGame } from "./useLiveGame.js";
import { RosterPaste } from "./RosterPaste.js";
import { ScreenSwitch } from "./WatchScreen.js";
import { VotePanel } from "./Vote.js";
import { FeedbackCard } from "./Feedback.js";
import { HighlightsLink } from "./HighlightsPage.js";
import { BeforeTheParty } from "./HostTips.js";
import { UndoButton, undoCommand } from "./Undo.js";
import { AskingToPlayPanel, CopyInvitation, useAskingToPlay, useWelcomeReturn } from "./Welcome.js";
import { DemoHint } from "./Demo.js";
import { InviteQr } from "./InviteQr.js";
import { GuestView, JoinPanel } from "./GuestView.js";
import { GuestPlayers } from "./GuestPlayers.js";
import { FinalRoundPanel, Turn } from "./TurnCard.js";
import { useStars, Gifts } from "./GiftsList.js";
import { NameOrderToggle, playersAtoZ, rosterClash, useNameOrder } from "./PlayerNames.js";
export { Gifts } from "./GiftsList.js";

/** `gameId`: the Game to show, when it isn't the one in the address (the front page's sample phone). */
export function GamePage({ gameId }: { gameId?: string } = {}) {
  const api = useApi();
  const { id: inAddress = "" } = useParams();
  const id = gameId ?? inAddress;
  const [game, accept, feedChanges, staffChanges, connection] = useLiveGame(id);
  const staffRole = useStaff(game, staffChanges);
  const guestList = useGuestList(game, staffChanges);
  const watchers = useWatchers(game, staffChanges);
  const waitingRoom = useAskingToPlay(game, staffChanges);
  const guestOf = (playerId: string) => guestList.find((e) => e.playerId === playerId);
  const [error, setError] = useState<string | null>(null);
  // The last change the Host made never reached the server (offline): StaffOffline says so until one is saved.
  const [unsaved, setUnsaved] = useState(false);
  // The Game's QR code over a Host's phone console, for someone in the room to scan.
  const [showingQr, setShowingQr] = useState(false);
  const [order, setOrder] = useNameOrder();
  const [guestView, setGuestView] = useGuestPreview(id);
  const stars = useStars(id);
  const [posts, reloadFeed] = useFeed(id, feedChanges);
  const wide = useWideScreen();
  const signedIn = useSignedIn();
  const finishing = useWelcomeReturn(game, signedIn);
  useTheme(game && game !== "loading" ? game.theme : undefined);

  if (game === "loading") return <p className="muted">Loading…</p>;
  if (!game) return <p className="error">There's no Game at this link. Check it with your Host.</p>;

  // A Host or Co-host can look at the Game as a guest's phone shows it (and play from it, if they're a Player too).
  const previewing = game.role !== null && guestView;
  const runs = game.role !== null && !guestView;
  const joinOffered = !game.me && game.rosterMode === "self" && game.phase !== "ended";
  const nameOf = (playerId: string) => game.players.find((p) => p.id === playerId)?.name ?? "?";

  /** Makes a change; true once it's saved, false (with the reason shown) if it was refused or never got there. */
  async function send(command: Command): Promise<boolean> {
    if (game === "loading" || !game) return false;
    return shown(await api.command(game.id, command), command);
  }
  /** In a Game made for later: check-in opens, as people arrive, before the start. */
  async function openCheckIn() {
    if (game === "loading" || !game) return;
    shown(await api.openCheckIn(game.id).catch(() => ({ ok: false, code: "Unreachable", message: UNREACHABLE }) as const));
  }
  function shown(result: CommandResult, command?: Command): boolean {
    setUnsaved(!result.ok && result.code === "Unreachable");
    if (result.ok) {
      accept(result.game);
      setError(null);
    } else {
      setError(plainWords(result, command && "playerId" in command ? nameOf(command.playerId) : undefined));
    }
    return result.ok;
  }

  const players = (
    <section className="card">
      <h2>Players ({game.players.length})</h2>
      {runs && <NotCheckedInNote game={game} send={send} />}
      {runs && <Headcount game={game} waiting={waitingRoom.asking.length} watchers={watchers.length} />}
      {game.players.length === 0 ? (
        <p className="muted">No players yet.</p>
      ) : !runs ? (
        <GuestPlayers game={game} />
      ) : (
        <>
          {runs && game.players.length > 3 && <NameOrderToggle order={order} onChange={setOrder} setup={game.phase === "setup"} />}
          <ol className="roster" aria-label="Players">
            {(order === "az" ? playersAtoZ(game.players) : game.players).map((p) => (
              <li key={p.id}>
                <span data-name>{p.name}</span> <StaffMark role={runs ? staffRole(p.id) : undefined} />
                {runs && <RenameButton gameId={game.id} who={{ playerId: p.id }} name={p.name} />}
                {runs && <PlayerEmail gameId={game.id} playerId={p.id} name={p.name} entry={guestOf(p.id)} />}
                {runs && game.phase === "setup" && (
                  <button className="link" aria-label={`Remove ${p.name}`} onClick={() => send({ type: "RemovePlayer", playerId: p.id })}>
                    Remove
                  </button>
                )}
                {runs && canCallNext(game, p.id) && <CallNextButton game={game} playerId={p.id} name={p.name} send={send} />}
                {runs && canMarkGone(game, p.id) && <GoneButton game={game} playerId={p.id} name={p.name} send={send} />}
                {runs && <GoneMark game={game} playerId={p.id} name={p.name} send={send} />}
                {runs && <NotCheckedInMark game={game} playerId={p.id} name={p.name} send={send} />}
              </li>
            ))}
          </ol>
        </>
      )}
      {runs && game.phase === "playing" && game.players.some((p) => canCallNext(game, p.id)) && <CallNextHint />}
      {runs && game.players.some((p) => guestOf(p.id)) && <GuestMarksLegend />}
      {runs && <Watching game={game} watchers={watchers} />}
      {runs && game.phase !== "ended" && <AddPlayer players={game.players} onAdd={(name) => send({ type: "AddPlayer", playerId: crypto.randomUUID(), name })} />}
      {runs && game.phase === "setup" && <RosterPaste gameId={game.id} roster={game.players.map((p) => p.name)} onAdd={(name) => send({ type: "AddPlayer", playerId: crypto.randomUUID(), name })} />}
      {runs && <SendInvitations game={game} list={guestList} />}
      {runs && <CheckInList game={game} send={send} />}
      {runs && game.phase === "setup" && (
        <>
          <StartControls game={game} send={send} openCheckIn={openCheckIn} waitingRoom={waitingRoom.asking.length} />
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
          <UndoButton game={game} onUndo={() => void send(undoCommand(game))} />
        )}
      </section>
    )
  );

  // Someone who doesn't run the Game is on their phone: one panel at a time, picked from a tab bar.
  if (!runs) {
    return (
      <>
      <Reconnecting connection={connection} />
      {previewing && <GuestPreviewBar role={game.role} onBack={() => { setGuestView(false); window.scrollTo?.(0, 0); }} />}
      <GuestView
        // In the guest view, the Host's own tools (moderating Posts, the Vote's controls) stay out of it, as on a guest's phone.
        game={previewing ? { ...game, role: null } : game}
        accept={accept}
        posts={posts}
        reloadFeed={reloadFeed}
        stars={stars}
        joinOffered={joinOffered}
        players={players}
        signedIn={signedIn}
        welcome={gameId === undefined && !finishing && !previewing}
      />
      </>
    );
  }

  // A Host on a laptop gets v1's two-column console; on a phone, the single column below.
  if (wide) {
    return (
      <>
      <StaffOffline connection={connection} unsaved={unsaved} onDismiss={() => setUnsaved(false)} />
      <DemoHint game={game} />
      <NamesToApprove game={game} changes={staffChanges} />
      <AskingToPlayPanel game={game} asking={waitingRoom.asking} reload={waitingRoom.reload} />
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
        waitingRoom={waitingRoom.asking.length}
        resetTimer={async (playerId) => {
          const next = await api.resetTimer(game.id, playerId);
          if (next) accept(next);
        }}
        onGuestView={() => setGuestView(true)}
        joinPanel={game.me ? <p className="you">You're playing as {nameOf(game.me.playerId)}</p> : joinOffered && <JoinPanel game={game} onJoined={accept} host />}
        finalRoundPanel={game.phase === "playing" && game.active.length === 0 && game.gifts.length > 0 && <FinalRoundPanel game={game} send={send} />}
      />
      </>
    );
  }

  return (
    <div className="stack">
      <StaffOffline connection={connection} unsaved={unsaved} onDismiss={() => setUnsaved(false)} />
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
          <button className="link" onClick={() => { setGuestView(true); window.scrollTo?.(0, 0); }}>
            📱 Guest view
          </button>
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
      <AskingToPlayPanel game={game} asking={waitingRoom.asking} reload={waitingRoom.reload} />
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
          send={runs ? send : undefined}
          error={error}
        />
      )}

      <Feed game={game} posts={posts} reload={reloadFeed} offerSignIn={!joinOffered} />


      {game.phase !== "setup" && players}
    </div>
  );
}

/**
 * Whether this Host or Co-host has switched to the guest view of this Game. Kept for this browser tab, so a reload
 * stays where they were, and a fresh tab opens on the console.
 */
function useGuestPreview(gameId: string): [boolean, (on: boolean) => void] {
  const key = `ee-guest-view-${gameId}`;
  const [on, setOn] = useState(() => {
    try {
      return sessionStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  function set(next: boolean) {
    setOn(next);
    try {
      if (next) sessionStorage.setItem(key, "1");
      else sessionStorage.removeItem(key);
    } catch {
      // private browsing: it's just forgotten on reload
    }
  }
  return [on, set];
}

/** Over the guest view, for a Host or Co-host: what this is, and the way back to the console. */
function GuestPreviewBar({ role, onBack }: { role: GameView["role"]; onBack: () => void }) {
  return (
    <div className="guest-preview-bar" role="region" aria-label="Guest view">
      <p>
        📱 <strong>Guest view</strong> <span className="muted">· what guests see on their phones</span>
      </p>
      <button className="secondary" onClick={onBack}>
        {role === "cohost" ? "🛡" : "👑"} Back to Host console
      </button>
    </div>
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

/**
 * The rules' own messages are already plain; a few read better reworded for a Host mid-party. `who`: the Player the
 * refused change was for.
 */
export function plainWords(result: Extract<CommandResult, { ok: false }>, who?: string): string {
  const sentence = result.message.endsWith(".") ? result.message : `${result.message}.`;
  switch (result.code) {
    // Most often a second Host entering the same Turn a moment after the first (two Co-hosts at one party).
    case "NotActive":
      return who && result.message === "It isn't this Player's Turn"
        ? `Not saved: ${who} isn't up any more. Someone else may have just recorded their turn: check the lists, which show the latest.`
        : sentence;
    case "Changed":
      return `Not saved: ${sentence} The lists now show the latest.`;
    case "NoTakeBacks":
      return "No take-backs: a Player can't steal back the Gift that was just taken from them.";
    case "GiftNotOpened":
      return "That Gift hasn't been opened yet.";
    default:
      return result.message.endsWith(".") ? result.message : `${result.message}.`;
  }
}

function Settings({ game }: { game: GameView }) {
  const { activeSlots, maxSteals } = game.settings;
  return (
    <p className="muted">
      {activeSlots === 1 ? "1 player takes a turn at once" : `${activeSlots} players take a turn at once`} ·{" "}
      {maxSteals === 0 ? "no steals" : `Gifts are frozen after ${maxSteals} ${maxSteals === 1 ? "steal" : "steals"}`} ·{" "}
      {game.rosterMode === "self" ? "Players can sign up on their phones" : "the Host lets the Players in"}
    </p>
  );
}

/** Quick entry: the box clears and keeps focus, so the Host can type the next name straight away. */
function AddPlayer({ players, onAdd }: { players: readonly { name: string }[]; onAdd: (name: string) => Promise<unknown> }) {
  const [name, setName] = useState("");
  const [clash, setClash] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    // A name already playing stays in the box, with why, for the Host to add an initial.
    const taken = rosterClash(players, trimmed);
    setClash(taken);
    if (taken) return;
    setName("");
    input.current?.focus();
    // Not saved (offline, say): the name comes back, to try again.
    if ((await onAdd(trimmed)) === false) setName((now) => now || trimmed);
  }

  return (
    <>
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
      {clash && (
        <p className="error" role="alert">
          {clash}
        </p>
      )}
    </>
  );
}
