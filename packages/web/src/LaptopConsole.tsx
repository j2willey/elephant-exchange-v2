import { Headcount, Watching } from "./Watching.js";
import { CallNextButton, CallNextHint, canCallNext, canMarkGone, CheckInList, GoneButton, GoneMark, NotCheckedInNote, NotCheckedInMark, SkipButton, StartControls } from "./CheckIn.js";
import { aboutGift, GiftPitch } from "./Pitch.js";
import { RenameButton } from "./Rename.js";
import { GiftMedia } from "./GiftPosts.js";
import { GiftJourney, journeyLine } from "./GiftJourney.js";
import { StaffMark } from "./Cohosts.js";
import { GuestMarksLegend, PlayerEmail, SendInvitations } from "./GuestList.js";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { renderSVG } from "uqr";
import type { Command } from "@elephant/rules";
import type { GameView, GuestListEntry, Watcher, Post, SharedGame, Viewer } from "./api.js";
import { Countdown, TimerNote } from "./Countdown.js";
import { Feed } from "./Feed.js";
import { EndGame } from "./GameSettings.js";
import { ThemeLogo } from "./theme.js";
import mark from "./assets/brand-mark.webp";
import { VotePanel } from "./Vote.js";
import { HighlightsLink } from "./HighlightsPage.js";
import { FeedbackCard } from "./Feedback.js";
import { RosterPaste } from "./RosterPaste.js";
import { ScreenSwitch } from "./WatchScreen.js";
import { CopyInvitation } from "./Welcome.js";
import { BeforeTheParty } from "./HostTips.js";
import { UndoButton, undoCommand } from "./Undo.js";
import { SwapHoldersButton } from "./SwapHolders.js";
import { GiftFilter, matchesFilter } from "./GiftFilter.js";
import { Pacing } from "./Pacing.js";
import { NameOrderToggle, playersAtoZ, rosterClash, useNameOrder } from "./PlayerNames.js";

type Player = GameView["players"][number];
type Gift = GameView["gifts"][number];

/**
 * The Host console on a laptop, laid out as v1's was: a banner, a menu bar, the Participants beside the Gift
 * Tracker, and End Game at the foot. The Player who's up is at the top of the Participants with the turn's buttons;
 * a Steal is made by picking the Gift in the Gift Tracker. On a phone the single-column console is used instead.
 */
export function LaptopConsole({
  game,
  send,
  openCheckIn,
  error,
  accept,
  posts,
  reloadFeed,
  resetTimer,
  joinPanel,
  onGuestView,
  finalRoundPanel,
  staffRole,
  guestOf,
  guestList,
  watchers,
  waitingRoom,
}: {
  game: GameView;
  /** Whether a Player is the Host or a Co-host, marked beside their name. */
  staffRole: (playerId: string) => "host" | "cohost" | undefined;
  /** A Player's guest-list email and whether they're in yet (GuestList.tsx). */
  guestOf: (playerId: string) => GuestListEntry | undefined;
  /** The whole guest list, for Email invitations in the Invite dialog. */
  guestList: GuestListEntry[];
  /** Who's watching (signed in, not playing), shown under the Participants. */
  watchers: Watcher[];
  /** How many are in the waiting room, asking to play. */
  waitingRoom: number;
  /** Makes a change: true once it's saved; when it isn't, the reason is in `error`. */
  send: (command: Command) => Promise<boolean>;
  /** In a Game made for later: opens check-in, before the start. */
  openCheckIn: () => Promise<void>;
  error: string | null;
  accept: (game: SharedGame | null, viewer?: Partial<Viewer>) => void;
  posts: Post[];
  reloadFeed: () => void;
  resetTimer: (playerId: string) => Promise<void>;
  /** Shown when the Host may join as a Player too (a Self sign-up Game). */
  joinPanel: React.ReactNode;
  /** Switches to the guest view of this Game, as a guest's phone shows it. */
  onGuestView: () => void;
  finalRoundPanel: React.ReactNode;
}) {
  const [stealer, setStealer] = useState<string | null>(null);
  /**
   * What the Host typed to narrow the Gift Tracker. The box is always there, to find a Gift or who has it in a big
   * swap (the first live game had 50); it starts empty with each steal, and empties again once the steal is done.
   */
  const [filter, setFilter] = useState("");
  const filterBox = useRef<HTMLInputElement>(null);
  /** What the Host typed to find a Participant; whoever's up stays in view whatever it says. */
  const [findPlayer, setFindPlayer] = useState("");
  const [opening, setOpening] = useState<Player | null>(null);
  const [editing, setEditing] = useState<Gift | null>(null);
  const [inviting, setInviting] = useState(false);
  const [shown, setShown] = useState<"participants" | "gifts">("participants");
  const [order, setOrder] = useNameOrder();
  const playing = game.phase === "playing" || game.phase === "finalRound";
  // Once every Turn is done the end is near: End Game joins the menu bar too, for a Host who never noticed the foot.
  const nearTheEnd = game.phase === "finalRound" || (game.phase === "playing" && game.active.length === 0 && game.gifts.length > 0);
  // A steal in progress ends once that Player is no longer up (their turn was taken, undone or skipped).
  const stealing = stealer !== null && game.active.includes(stealer) ? stealer : null;
  const nameOf = (id: string | null) => game.players.find((p) => p.id === id)?.name ?? "?";
  /** The Gift No Take-Backs keeps the stealer from taking straight back, if they're a Victim. */
  const blocked = stealing !== null ? game.takenFrom[stealing] : undefined;
  // While picking, a Frozen Gift (one on the table can still be taken) and the stealer's own are left out.
  const pickable = stealing === null ? game.gifts : game.gifts.filter((g) => g.holderId !== stealing && !(g.frozen && g.holderId !== null));
  const hiddenCount = game.gifts.length - pickable.length;
  const stealableCount = pickable.filter((g) => g.id !== blocked).length;
  const listed = pickable.filter((g) => matchesFilter(filter, g.name, g.holderId === null ? "" : nameOf(g.holderId)));

  // Escape cancels a steal in progress, as Cancel does, unless a dialog is open to take it.
  const cancelling = stealing !== null && opening === null && editing === null && !inviting;
  useEffect(() => {
    if (!cancelling) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelSteal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancelling]);

  function startSteal(playerId: string) {
    setFilter("");
    setStealer(playerId);
    filterBox.current?.focus();
  }

  function cancelSteal() {
    setStealer(null);
    setFilter("");
  }

  async function steal(gift: Gift) {
    if (!stealing) return;
    cancelSteal();
    await send(gift.holderId === null ? { type: "TakeReturnedGift", playerId: stealing, giftId: gift.id } : { type: "Steal", playerId: stealing, giftId: gift.id, fromPlayerId: gift.holderId });
  }

  const playerList =
    game.players.length === 0 ? (
      <p className="muted">No participants yet.</p>
    ) : (
      <>
        <TimerNote game={game} />
        <div className="lc-list-tools">
          {game.players.length > 3 && <NameOrderToggle order={order} onChange={setOrder} setup={game.phase === "setup"} />}
          {game.players.length > 10 && (
            <input
              type="search"
              className="gift-filter lc-find"
              aria-label="Find a participant"
              placeholder="Find a participant…"
              autoComplete="off"
              maxLength={100}
              value={findPlayer}
              onChange={(e) => setFindPlayer(e.target.value)}
            />
          )}
        </div>
        <ul className="lc-players">
          {(order === "az" ? playersAtoZ(game.players) : inPlayOrder(game))
            .filter((p) => game.active.includes(p.id) || matchesFilter(findPlayer, p.name))
            .map((p) => (
            <ParticipantRow
              key={p.id}
              game={game}
              player={p}
              stealing={stealing === p.id}
              onOpen={() => setOpening(p)}
              onSteal={() => startSteal(p.id)}
              onCancelSteal={cancelSteal}
              send={send}
              resetTimer={() => resetTimer(p.id)}
              staff={staffRole(p.id)}
              guest={guestOf(p.id)}
            />
          ))}
        </ul>
        {game.players.some((p) => guestOf(p.id)) && <GuestMarksLegend />}
        {game.players.some((p) => canCallNext(game, p.id)) && <CallNextHint />}
      </>
    );
  const giftList =
    game.gifts.length === 0 ? (
      <p className="muted">No gifts opened yet.</p>
    ) : listed.length === 0 ? (
      <p className="muted">{filter.trim() !== "" ? "No gifts match." : "No gifts can be stolen right now."}</p>
    ) : (
      <ul className="lc-gifts">
        {listed.map((g) => {
          const takenBack = stealing !== null && g.id === blocked;
          const takeable = stealing !== null && !takenBack;
          return (
            <li key={g.id} id={`gift-${g.id}`} tabIndex={-1} aria-label={g.name}>
              <GiftMedia giftName={g.name} journey={journeyLine(game, g)} posts={aboutGift(posts, g.id).filter((p) => p.status === "visible")} />
              <span className="lc-gift-name">
                <strong>{g.name}</strong>
                {g.frozen && <span className="badge">Frozen</span>}
                {g.named ? (
                  <button className="link" aria-label={`Edit ${g.name}`} title="Edit" onClick={() => setEditing(g)}>
                    ✏️
                  </button>
                ) : (
                  <button className="needs-name" aria-label={`What is ${g.name}?`} onClick={() => setEditing(g)}>
                    ✏️ What is it?
                  </button>
                )}
                {stealing === null && <SwapHoldersButton game={game} gift={g} send={send} error={error} />}
                {g.description && <span className="gift-desc">{g.description}</span>}
                <GiftJourney game={game} gift={g} />
                <GiftPitch game={game} gift={g} posts={posts} reload={reloadFeed} />
              </span>
              <span className="muted">{g.holderId === null ? "On the table" : <>Held by <strong>{nameOf(g.holderId)}</strong></>}</span>
              <span className="lc-steals">
                {g.steals}/{game.settings.maxSteals} steals
              </span>
              {takeable && (
                <button onClick={() => void steal(g)} aria-label={`Select gift ${g.name}`}>
                  Select gift
                </button>
              )}
              {takenBack && (
                <span className="badge lc-no-take-backs" title={`${nameOf(stealing)} can't steal back the Gift just taken from them`}>
                  No take-backs
                </span>
              )}
            </li>
          );
        })}
      </ul>
    );

  return (
    <div className="laptop">
      {/* One compact block: the Game's name and rules on a single strip, the menu right under it, so the lists start high. */}
      <header role="banner" className="lc-header">
        <div className="lc-banner">
          <Link to="/" className="lc-home" aria-label="Elephant Exchange home" title="Elephant Exchange">
            <img src={mark} width={128} height={128} alt="" />
          </Link>
          <ThemeLogo theme={game.theme} />
          <h2>{game.name}</h2>
          {game.tagline && <p className="game-tagline">{game.tagline}</p>}
          {game.phase === "ended" ? (
            <h3 className="lc-over">Game over</h3>
          ) : (
            <p className="lc-rules">
              {game.settings.activeSlots === 1 ? "1 player takes a turn at once" : `${game.settings.activeSlots} players take a turn at once`} ·{" "}
              {game.settings.maxSteals === 0 ? "no steals" : `Gifts are frozen after ${game.settings.maxSteals} steals`}
            </p>
          )}
        </div>

        <nav className="lc-menu" aria-label="Console">
          <a href={`/games/${game.id}/screen`} target="_blank" rel="noopener">
            📺 Scoreboard
          </a>
          <ScreenSwitch game={game} />
          <button className="secondary" onClick={() => setInviting(true)}>
            🔗 Invite
          </button>
          {nearTheEnd && <EndGame game={game} onEnded={accept} label="🛑 End Game" />}
          <span className="lc-menu-right">
            {game.demo && window.self === window.top && <Link to={`/games/${game.id}/demo`}>🖥 Demo view</Link>}
            <button className="link" onClick={onGuestView}>
              📱 Guest view
            </button>
            {game.role === "host" && <Link to={`/games/${game.id}/cohosts`}>🛡 Co-hosts</Link>}
            <Link to={`/games/${game.id}/settings`}>⚙ Settings</Link>
          </span>
        </nav>
      </header>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <BeforeTheParty game={game} onInvite={() => setInviting(true)} />
      <NotCheckedInNote game={game} send={send} />

      <div className="lc-columns">
        {game.phase === "ended" ? (
          // Once it's over, Participants and the Gift Tracker say the same thing both ways round: one panel, two tabs.
          <section className="card" aria-label="Who has what">
            <div role="tablist" aria-label="Who has what" className="lc-tabs">
              {(
                [
                  ["participants", "Participants"],
                  ["gifts", "Gifts"],
                ] as const
              ).map(([id, label]) => (
                <button key={id} id={`lc-tab-${id}`} role="tab" className="toggle" aria-selected={shown === id} aria-controls="lc-tabpanel" onClick={() => setShown(id)}>
                  {label}
                </button>
              ))}
            </div>
            <div role="tabpanel" id="lc-tabpanel" aria-labelledby={`lc-tab-${shown}`}>
              {shown === "participants" ? playerList : giftList}
            </div>
          </section>
        ) : (
          <section className="card" aria-label="Participants">
            <div className="lc-head">
              <h2>Participants ({game.players.length})</h2>
              {playing && (
                <UndoButton game={game} label="↩ Undo last pick" onUndo={() => void send(undoCommand(game))} />
              )}
            </div>
            <Headcount game={game} waiting={waitingRoom} watchers={watchers.length} />
            <Pacing game={game} />
            {game.phase === "finalRound" && (
              <p className="lc-note">
                Final Round · {game.leftoverGifts} unopened {game.leftoverGifts === 1 ? "gift" : "gifts"} left
              </p>
            )}
            <AddParticipant players={game.players} onAdd={(name) => send({ type: "AddPlayer", playerId: crypto.randomUUID(), name })} />
            {game.phase === "setup" && <RosterPaste gameId={game.id} roster={game.players.map((p) => p.name)} onAdd={(name) => send({ type: "AddPlayer", playerId: crypto.randomUUID(), name })} />}
            <CheckInList game={game} send={send} />
            {game.phase === "setup" && (
              <>
                <StartControls game={game} send={send} openCheckIn={openCheckIn} waitingRoom={waitingRoom} />
                <p className="playbook-nudge">
                  📖 Before the party: the <Link to="/guide">Host's Guide</Link> explains how it all works.
                </p>
              </>
            )}
            {playerList}
            <Watching game={game} watchers={watchers} />
            {joinPanel}
          </section>
        )}

        <div className="lc-right">
          {finalRoundPanel}
          {game.phase === "ended" && (
            <>
              <HighlightsLink game={game} />
              <VotePanel game={game} accept={accept} />
              <FeedbackCard game={game} />
            </>
          )}
          {game.phase !== "ended" && (
            <section className="card" aria-label="Gift Tracker">
              <h2>Gift Tracker</h2>
              {game.gifts.length > 0 && (
                <div className="lc-tracker-tools">
                  {stealing && <p className="lc-note">Pick the Gift {nameOf(stealing)} takes.</p>}
                  <GiftFilter ref={filterBox} value={filter} onChange={setFilter} autoFocus={stealing !== null} />
                  {stealing && hiddenCount > 0 && (
                    <p className="muted lc-showing">
                      Showing {stealableCount} stealable {stealableCount === 1 ? "gift" : "gifts"}
                    </p>
                  )}
                </div>
              )}
              {giftList}
            </section>
          )}
          <Feed game={game} posts={posts} reload={reloadFeed} offerSignIn={false} composer={false} postToggle />
        </div>
      </div>

      <footer className="lc-foot">
        {game.phase !== "ended" && <EndGame game={game} onEnded={accept} label="🛑 End Game" />}
        <span className="lc-legend muted">🎁 Open · 😈 Steal · ⤵ Skip · 🕒 Reset timer · ↩ Undo · ✏️ Edit gift · ⇄ Swap holders</span>
      </footer>

      {opening && (
        <GiftDialog
          title={`🎁 Opening a gift for ${opening.name}`}
          label={`Open a gift for ${opening.name}`}
          error={error}
          onCancel={() => setOpening(null)}
          onSave={async ({ name, description }) => {
            // The dialog stays open, with what was typed, until the Open is saved: a Save that didn't take used to
            // close it anyway, and the Host found out only when the same Player was still up.
            if (await send({ type: "OpenGift", playerId: opening.id, giftId: crypto.randomUUID(), name, ...(description ? { description } : {}) })) setOpening(null);
          }}
          onLater={async () => {
            if (await send({ type: "OpenGift", playerId: opening.id, giftId: crypto.randomUUID(), name: "" })) setOpening(null);
          }}
        />
      )}
      {editing && (
        <GiftDialog
          title={editing.named ? "✏️ Edit gift" : `✏️ What is ${editing.name}?`}
          label={`Edit ${editing.name}`}
          context={editing.holderId === null ? "On the table" : `Held by ${nameOf(editing.holderId)}`}
          gift={editing.named ? editing : { ...editing, name: "" }}
          error={error}
          onCancel={() => setEditing(null)}
          onSave={async ({ name, description }) => {
            if (await send({ type: "DescribeGift", giftId: editing.id, name, description })) setEditing(null);
          }}
        />
      )}
      {inviting && <InviteDialog game={game} guestList={guestList} onClose={() => setInviting(false)} />}
    </div>
  );
}

/** Who's up first, then who's on deck, then everyone still waiting, then those who have a Gift; before the start, as added. */
function inPlayOrder(game: GameView): Player[] {
  if (game.phase === "setup") return game.players;
  const rank = (p: Player) =>
    game.active.includes(p.id) ? 0 : game.onDeck.includes(p.id) ? 1 : game.gifts.some((g) => g.holderId === p.id) ? 3 : 2;
  const first = (p: Player) => (game.active.includes(p.id) ? game.active.indexOf(p.id) : game.onDeck.indexOf(p.id));
  return [...game.players].sort((a, b) => rank(a) - rank(b) || first(a) - first(b));
}

function ParticipantRow({
  game,
  player,
  stealing,
  onOpen,
  onSteal,
  onCancelSteal,
  send,
  resetTimer,
  staff,
  guest,
}: {
  game: GameView;
  player: Player;
  staff?: "host" | "cohost" | undefined;
  guest: GuestListEntry | undefined;
  stealing: boolean;
  onOpen: () => void;
  onSteal: () => void;
  onCancelSteal: () => void;
  send: (command: Command) => Promise<unknown>;
  resetTimer: () => Promise<void>;
}) {
  const up = game.active.includes(player.id) && (game.phase === "playing" || game.phase === "finalRound");
  const onDeck = game.onDeck.includes(player.id);
  const held = game.gifts.find((g) => g.holderId === player.id);
  const final = game.phase === "finalRound";
  const waitingCheckIn = game.phase === "playing" && game.checkIn.waiting.includes(player.id);
  const gone = game.gone.includes(player.id);
  const status = up ? "up now" : onDeck ? "on deck" : held ? `holding ${held.name}` : game.phase === "setup" ? "added" : gone ? "gone home" : waitingCheckIn ? "not checked in" : "waiting";

  return (
    <li aria-label={`${player.name} — ${status}`} className={up ? "lc-up" : undefined}>
      <span className="lc-name">
        {player.name} <StaffMark role={staff} /> <RenameButton gameId={game.id} who={{ playerId: player.id }} name={player.name} />{" "}
        <PlayerEmail gameId={game.id} playerId={player.id} name={player.name} entry={guest} />
      </span>
      {up ? (
        <span className="lc-turn">
          <Countdown game={game} playerId={player.id} name={player.name} />
          {stealing ? (
            <>
              <span className="lc-note">Select a gift in the Gift Tracker →</span>
              <button className="lc-act" aria-label={`Cancel ${player.name}'s steal`} onClick={onCancelSteal}>
                ❌
              </button>
            </>
          ) : (
            <>
              {final && held && (
                <button
                  className="lc-act lc-wide"
                  title={`Or open, take or steal: ${held.name} goes back on the table`}
                  onClick={() => void send({ type: "KeepGift", playerId: player.id })}
                >
                  Keep {held.name}
                </button>
              )}
              {(!final || game.leftoverGifts > 0) && (
                <button className="lc-act" aria-label={`Open a gift for ${player.name}`} title="Open" onClick={onOpen}>
                  🎁 <span className="lc-act-text">Open</span>
                </button>
              )}
              <button className="lc-act" aria-label={`Steal for ${player.name}`} title="Steal" onClick={onSteal}>
                😈 <span className="lc-act-text">Steal</span>
              </button>
              {!final && (
                <SkipButton game={game} playerId={player.id} name={player.name} send={send} className="lc-act" title="Skip">
                  ⤵ <span className="lc-act-text">Skip</span>
                </SkipButton>
              )}
              {canMarkGone(game, player.id) && (
                <GoneButton game={game} playerId={player.id} name={player.name} send={send} className="lc-act">
                  🚪 <span className="lc-act-text">Gone</span>
                </GoneButton>
              )}
              {game.clock.turnSeconds > 0 && (
                <button className="lc-act" aria-label={`Reset ${player.name}'s timer`} title="Reset timer" onClick={() => void resetTimer()}>
                  🕒
                </button>
              )}
            </>
          )}
        </span>
      ) : (
        <span className="lc-state muted">
          {onDeck ? (
            <span className="badge">On deck</span>
          ) : held ? (
            `🎁 ${held.name}`
          ) : game.phase === "setup" ? (
            ""
          ) : gone ? (
            <GoneMark game={game} playerId={player.id} name={player.name} send={send} />
          ) : waitingCheckIn ? (
            <NotCheckedInMark game={game} playerId={player.id} name={player.name} send={send} />
          ) : (
            "⏳"
          )}
          {game.phase === "setup" && (
            <button className="link" aria-label={`Remove ${player.name}`} onClick={() => void send({ type: "RemovePlayer", playerId: player.id })}>
              Remove
            </button>
          )}
          {canCallNext(game, player.id) && (
            <CallNextButton game={game} playerId={player.id} name={player.name} send={send} title="Has to leave early? Up next, ahead of the random draw" />
          )}
          {canMarkGone(game, player.id) && <GoneButton game={game} playerId={player.id} name={player.name} send={send} />}
        </span>
      )}
    </li>
  );
}

/**
 * Quick entry, as in v1: the box clears and keeps focus for the next name. A name already playing stays in the box,
 * with why, for the Host to add an initial.
 */
function AddParticipant({ players, onAdd }: { players: readonly Player[]; onAdd: (name: string) => Promise<unknown> }) {
  const [name, setName] = useState("");
  const [clash, setClash] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const taken = rosterClash(players, trimmed);
    setClash(taken);
    if (taken) return;
    setName("");
    // Not saved (offline, say): the name comes back, to try again.
    if ((await onAdd(trimmed)) === false) setName((now) => now || trimmed);
  }
  return (
    <>
      <form className="inline" onSubmit={submit}>
        <label htmlFor="lc-name" className="visually-hidden">
          Participant's name
        </label>
        <input id="lc-name" placeholder="Name" autoComplete="off" autoCapitalize="words" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={!name.trim()}>
          Add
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

/** What's inside a Gift and any details, as in v1: for a Gift being opened, or to correct one already opened. */
function GiftDialog({
  title,
  label,
  context,
  gift,
  error,
  onSave,
  onCancel,
  onLater,
}: {
  title: string;
  label: string;
  context?: string;
  gift?: { name: string; description: string };
  /** Why the last change wasn't saved, shown in the dialog, which stays open to try again. */
  error: string | null;
  /** Closes the dialog once saved; otherwise it stays open, with what was typed. */
  onSave: (gift: { name: string; description: string }) => Promise<void>;
  onCancel: () => void;
  /** When opening: record the open now and leave the name for later (a busy party). */
  onLater?: () => Promise<void>;
}) {
  const [name, setName] = useState(gift?.name ?? "");
  const [description, setDescription] = useState(gift?.description ?? "");
  const [saving, setSaving] = useState(false);
  // Only errors from this dialog's own tries: one already on the console when it opened isn't about this gift.
  const [tried, setTried] = useState(false);
  // A press that starts on the backdrop closes the dialog, unless something's been typed: a click that lands a
  // little outside (or a text selection dragged past the edge) shouldn't throw away a gift's name.
  const [pressedOutside, setPressedOutside] = useState(false);
  const typed = name.trim() !== (gift?.name ?? "").trim() || description.trim() !== (gift?.description ?? "").trim();

  async function attempt(save: () => Promise<void>) {
    if (saving) return;
    setSaving(true);
    setTried(true);
    try {
      await save();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="lc-overlay"
      onMouseDown={(e) => setPressedOutside(e.target === e.currentTarget)}
      onClick={(e) => {
        if (e.target === e.currentTarget && pressedOutside && !typed && !saving) onCancel();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="card lc-dialog"
        onKeyDown={(e) => e.key === "Escape" && !saving && onCancel()}
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void attempt(() => onSave({ name: name.trim(), description: description.trim() }));
        }}
      >
        <h2>{title}</h2>
        {context && <p className="muted">{context}</p>}
        <label htmlFor="lc-gift">What's inside?</label>
        <input id="lc-gift" autoFocus autoComplete="off" maxLength={100} placeholder="e.g. Bluetooth speaker" value={name} onChange={(e) => setName(e.target.value)} />
        <label htmlFor="lc-gift-desc">Details (optional)</label>
        <input id="lc-gift-desc" autoComplete="off" maxLength={300} placeholder="e.g. waterproof, with a strap" value={description} onChange={(e) => setDescription(e.target.value)} />
        {tried && !saving && error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="inline">
          <button type="button" className="secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          {onLater && (
            <button type="button" className="secondary" disabled={saving} onClick={() => void attempt(onLater)}>
              ⏩ Name it later
            </button>
          )}
          <button type="submit" disabled={!name.trim() || saving}>
            {saving ? "Saving…" : tried && error ? "Try again" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** The guests' link and its QR code, for the Host to show or send. */
function InviteDialog({ game, guestList, onClose }: { game: GameView; guestList: GuestListEntry[]; onClose: () => void }) {
  const url = `${window.location.origin}/games/${game.id}`;
  const qr = useMemo(() => `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(url, { border: 2 }))}`, [url]);
  const [copied, setCopied] = useState(false);
  return (
    <div className="lc-overlay" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label="Invite guests" className="card lc-dialog" onClick={(e) => e.stopPropagation()}>
        <h2>Invite guests</h2>
        <img src={qr} alt="QR code to join this Game" width={220} height={220} />
        <p className="select-all">{url}</p>
        <p className="muted hint">
          {game.keyword ? (
            <>
              Can't scan or open the link? Guests go to <strong>{window.location.host}</strong> and type <strong>{game.keyword}</strong>.{" "}
            </>
          ) : (
            <>Guests who can't scan can type a party keyword instead: set one in ⚙ Settings. </>
          )}
          Sending it ahead? Copy invitation gives a few lines with the Game's name, When &amp; where
          {game.whenWhere ? "" : " (set it in ⚙ Settings)"} and this link, to paste into your own email or team chat.
        </p>
        <div className="inline">
          {navigator.clipboard && (
            <button
              className="secondary"
              onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}
            >
              {copied ? "Copied!" : "Copy link"}
            </button>
          )}
          <CopyInvitation game={game} />
          <button onClick={onClose}>Done</button>
        </div>
        <h3>Personal invitations</h3>
        <SendInvitations game={game} list={guestList} />
      </section>
    </div>
  );
}
