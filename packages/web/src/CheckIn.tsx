/**
 * Check-in, in a Game made for later (docs/check-in-plan.md). On the day, the Host opens check-in as people arrive,
 * well before the start; everyone who signed up ahead confirms on their phone that they brought their gift. Only
 * those checked in are called, so nobody who forgot theirs takes a Gift from someone else.
 */
import { useEffect, useState, type ReactNode } from "react";
import type { Command } from "@elephant/rules";
import type { CommandResult, GameView, LeftPlayer, SharedGame, Viewer } from "./api.js";
import { useApi } from "./ApiContext.js";

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

/** The Players who haven't checked in, in Roster order. */
const notCheckedIn = (game: GameView) => game.players.filter((p) => game.checkIn.waiting.includes(p.id));

/**
 * The Host's way to begin, where Start game was: in a Game made for later, Open check-in first, as people arrive;
 * then Start game, which asks first if anyone hasn't checked in. The consoles show the CheckInList above it.
 */
export function StartControls({
  game,
  send,
  openCheckIn,
  waitingRoom = 0,
}: {
  game: GameView;
  send: (c: Command) => Promise<unknown>;
  openCheckIn: () => Promise<void>;
  /** How many are still in the waiting room, asking to play. */
  waitingRoom?: number;
}) {
  const [asking, setAsking] = useState(false);
  // Gifts on the table, if the Host counts them: optional, since a pile of packages is hard to count.
  const [gifts, setGifts] = useState("");
  if (game.phase !== "setup") return null;
  const { open, waiting } = game.checkIn;

  if (game.later && !open)
    return (
      <div className="stack check-in-start">
        <button onClick={() => void openCheckIn()}>Open check-in</button>
        <p className="muted hint">
          Do this as people arrive, well before you start. Everyone who signed up ahead confirms on their phone that they
          brought their gift. Then press Start game when the swap begins.
        </p>
      </div>
    );

  const ready = game.players.length - waiting.length;
  const counted = /^\d+$/.test(gifts.trim()) ? Number(gifts.trim()) : null;
  const notes: string[] = [];
  if (waiting.length > 0)
    notes.push(`${people(waiting.length)} ${waiting.length === 1 ? "hasn't" : "haven't"} checked in yet. They won't be called unless they check in.`);
  if (waitingRoom > 0)
    notes.push(`${people(waitingRoom)} ${waitingRoom === 1 ? "is" : "are"} still in the waiting room. You can let them in later; they'll join those not called yet.`);
  if (counted !== null && counted !== ready)
    notes.push(`You counted ${counted} ${counted === 1 ? "gift" : "gifts"} for ${ready} ${ready === 1 ? "Player" : "Players"}. Worth a quick check before you start.`);
  const start = () => {
    setAsking(false);
    void send({ type: "StartGame" });
  };
  return (
    <>
      <label className="gift-count">
        Gifts on the table <span className="muted">(optional)</span>{" "}
        <input type="number" inputMode="numeric" min={0} value={gifts} onChange={(e) => setGifts(e.target.value)} aria-describedby="gift-count-hint" />
      </label>
      <p id="gift-count-hint" className="muted hint">
        {counted === null
          ? "If you count the gifts, we'll check it against the Players."
          : counted === ready
            ? `✓ ${counted} gifts, ${ready} Players: it matches.`
            : `${counted} ${counted === 1 ? "gift" : "gifts"}, ${ready} ${ready === 1 ? "Player" : "Players"}: they don't match.`}
      </p>
      {asking ? (
        <div className="stack start-anyway" role="group" aria-label="Start anyway?">
          {notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
          {waiting.length > 0 && (
            <>
              <p className="muted hint">Call out their names: check in anyone who's here with their gift, or say they're not playing.</p>
              <WaitingNames game={game} send={send} label="Not checked in yet, before the start" />
            </>
          )}
          <p>Start anyway?</p>
          <div className="inline">
            <button onClick={start}>Start anyway</button>
            <button className="secondary" onClick={() => setAsking(false)}>
              Not yet
            </button>
          </div>
        </div>
      ) : (
        <button disabled={ready < 2} onClick={() => (notes.length > 0 ? setAsking(true) : start())}>
          Start game
        </button>
      )}
      {ready < 2 && <p className="muted hint">{open ? "At least 2 players need to check in to start." : "Add at least 2 players to start."}</p>}
    </>
  );
}

/**
 * For the Host and Co-hosts before the start: how many have checked in, and who hasn't, each to check in by hand
 * (here with their gift, or no phone) or mark as not playing. Shown once check-in is open, and in a Game made for
 * right now while a Player from the guest list hasn't yet confirmed their gift. After the start, NotCheckedInNote.
 */
export function CheckInList({ game, send }: { game: GameView; send: (c: Command) => Promise<unknown> }) {
  const { open, waiting } = game.checkIn;
  // Once the Game is under way, NotCheckedInNote takes over, at the top of the console.
  if (game.phase !== "setup" || (!open && waiting.length === 0)) return null;
  return (
    <section className="check-in-list stack" aria-label="Check-in">
      <p>
        <strong>
          Checked in: {game.players.length - waiting.length} of {game.players.length}
        </strong>
      </p>
      {waiting.length > 0 && (
        <>
          <p className="muted hint">Not checked in yet. Nobody is called until they check in, on their phone or here.</p>
          <WaitingNames game={game} send={send} label="Not checked in yet" />
        </>
      )}
    </section>
  );
}

/**
 * On a Player's phone once check-in is open, until they answer: "Did you bring your gift today?" Yes checks them
 * in; "I forgot it" makes them a Guest by the same name, who can still follow along and chat.
 */
export function CheckInAsk({ game, accept }: { game: GameView; accept: (game: SharedGame | null, viewer?: Partial<Viewer>) => void }) {
  const api = useApi();
  const [watching, setWatching] = useState(false);
  const [failed, setFailed] = useState<boolean | "offline">(false);
  // Once check-in is open, or in a Game made for right now, for a Player the Host put on the guest list.
  const due = game.phase !== "ended" && game.me !== null && game.checkIn.waiting.includes(game.me.playerId);

  if (watching)
    return (
      <section className="card check-in-ask" aria-label="Check in">
        <p>No worries: you're watching this one. You can still follow along, chat and react.</p>
        <button className="secondary" onClick={() => setWatching(false)}>
          OK
        </button>
      </section>
    );
  if (!due) return null;

  async function answer(playing: boolean) {
    const name = game.players.find((p) => p.id === game.me?.playerId)?.name ?? null;
    const result: CommandResult = await api.checkIn(game.id, playing);
    if (!result.ok) return setFailed(result.code === "Unreachable" ? "offline" : true);
    setFailed(false);
    accept(result.game, playing ? {} : { me: null, myName: { name, locked: false, pending: null } });
    if (!playing) setWatching(true);
  }

  return (
    <section className="card check-in-ask stack" aria-label="Check in">
      <h2>Did you bring your gift today?</h2>
      <p className="muted">Check in, and you'll be called up to play when your turn comes.</p>
      <div className="inline">
        <button onClick={() => void answer(true)}>Yes, I'm playing</button>
        <button className="secondary" onClick={() => void answer(false)}>
          I forgot it, I'll watch
        </button>
      </div>
      {failed && (
        <p className="error" role="alert">
          {failed === "offline" ? "That didn't go through: this phone has no connection. Check your Wi-Fi or signal, then try again." : "That didn't go through. Please try again."}
        </p>
      )}
    </section>
  );
}

/**
 * A Player's way off the Players, on their Players tab: they clicked through, or find they've no gift after all. They
 * follow along as a Guest by the same name. Not once they've played or hold a Gift (the rules refuse), nor while
 * it's their Turn (the Host sorts that out). Rejoining puts them back in the random Draw, not at the end of a line.
 */
export function LeavePlayers({ game, accept }: { game: GameView; accept: (game: SharedGame | null, viewer?: Partial<Viewer>) => void }) {
  const api = useApi();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const me = game.me?.playerId;
  if (!me || (game.phase !== "setup" && game.phase !== "playing")) return null;
  if (game.checkIn.waiting.includes(me)) return null; // CheckInAsk is asking them already
  if (game.active.includes(me) || game.gifts.some((g) => g.holderId === me)) return null;
  const name = game.players.find((p) => p.id === me)?.name ?? null;

  async function leave() {
    setBusy(true);
    const result = await api.checkIn(game.id, false);
    setBusy(false);
    if (!result.ok) return setError(result.message.endsWith(".") ? result.message : `${result.message}.`);
    accept(result.game, { me: null, myName: { name, locked: false, pending: null } });
  }

  if (!asking)
    return (
      <button type="button" className="link" onClick={() => setAsking(true)}>
        Not playing after all?
      </button>
    );
  return (
    <div className="stack leave-players" role="group" aria-label="Not playing after all?">
      <p>
        <strong>Take yourself off the Players?</strong> No worries, it happens. You'll follow along as a guest, by the
        same name, and can still chat and vote.
      </p>
      <div className="inline">
        <button type="button" disabled={busy} onClick={() => void leave()}>
          👓 Yes, I'll watch
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => setAsking(false)}>
          🎁 Keep me in
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** For the Host and Co-hosts: Players who took themselves off the Players, each until someone says OK. */
export function LeftPanel({ game, changes }: { game: GameView; changes: number }) {
  const api = useApi();
  const [left, setLeft] = useState<LeftPlayer[]>([]);
  const [seen, setSeen] = useState(0);
  useEffect(() => {
    if (game.role === null) return setLeft([]);
    let current = true;
    api.leftPlayers(game.id).then(
      (list) => current && setLeft(list),
      () => {}, // keep what we had
    );
    return () => {
      current = false;
    };
  }, [api, game.id, game.role, changes, seen]);
  if (left.length === 0) return null;
  const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return (
    <section className="card names-waiting" aria-label="Left the Players">
      <h2>Left the Players</h2>
      <ul className="people">
        {left.map((l) => (
          <li key={l.key} aria-label={l.name}>
            <span className="person">
              <strong>{l.name}</strong> isn't playing after all, and is watching instead ({time(l.at)}).
            </span>
            <button type="button" className="secondary" onClick={() => void api.dismissLeft(game.id, l.key).then(() => setSeen((n) => n + 1))}>
              OK
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Whether the Host or a Co-host can call this Player next: the Game is under way (not the Final Round), and they're
 * checked in but not called yet. Everyone else is still drawn at random.
 */
export const canCallNext = (game: GameView, playerId: string) =>
  game.phase === "playing" &&
  !game.active.includes(playerId) &&
  !game.onDeck.includes(playerId) &&
  !game.checkIn.waiting.includes(playerId) &&
  !game.gone.includes(playerId) &&
  !game.gifts.some((g) => g.holderId === playerId);

/**
 * Whether the Host or a Co-host can mark this Player gone home: the Game is under way and they haven't played (they
 * hold no Gift and aren't a Victim), whether waiting, On Deck or up now. Without it, the Host could only Skip them,
 * and the Draw kept calling them back (Jim, 2026-12-15).
 */
export const canMarkGone = (game: GameView, playerId: string) =>
  game.phase === "playing" && !game.gone.includes(playerId) && !(playerId in game.takenFrom) && !game.gifts.some((g) => g.holderId === playerId);

/** Under the Players for the Host and Co-hosts during play: how the next Player is chosen, and Call next. */
export function CallNextHint() {
  return (
    <p className="muted hint">
      Each next Player is drawn at random from those not called yet. Someone who has to leave early? Call next puts
      them up next, ahead of the draw. Already gone, before their turn? Gone home holds them aside, so they're not drawn.
    </p>
  );
}

/**
 * Call next, on the Host's phone and laptop: a stray tap beside a name would push the wrong person to the front of On
 * deck, so it asks first, inline, and says when it closes Undo (it clears the Pick that could be undone).
 */
export function CallNextButton({
  game,
  playerId,
  name,
  send,
  title,
}: {
  game: GameView;
  playerId: string;
  name: string;
  send: (command: Command) => unknown;
  title?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button className="link" aria-label={`Call ${name} next`} title={title} onClick={() => setAsking(true)}>
        Call next
      </button>
    );
  }
  const line = `Call ${name} up next?${game.lastPick !== null ? " (closes Undo)" : ""}`;
  return (
    <span role="group" aria-label={line} className="confirm-inline">
      <span>{line}</span>
      <button
        className="secondary"
        onClick={() => {
          setAsking(false);
          void send({ type: "CallNext", playerId });
        }}
      >
        Yes, call next
      </button>
      <button className="link" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </span>
  );
}

/**
 * Gone home, on the Host's phone and laptop, for a Player who left before playing: unlike a Skip, the Draw never
 * calls them back. They're held aside, still on the Roster, and Back puts them back in the Draw in case it was a
 * mistake or they return (Jim, 2026-12-15). Asks first, inline, since it closes Undo and moves the line along.
 */
export function GoneButton({
  game,
  playerId,
  name,
  send,
  className = "link",
  children,
}: {
  game: GameView;
  playerId: string;
  name: string;
  send: (command: Command) => unknown;
  className?: string;
  children?: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button className={className} aria-label={`${name} has gone home`} title="Left before their turn? Hold them aside, so they're not drawn" onClick={() => setAsking(true)}>
        {children ?? "Gone home"}
      </button>
    );
  }
  const line = `${name} has gone home? They won't be drawn unless you bring them back.${game.lastPick !== null ? " (closes Undo)" : ""}`;
  return (
    <span role="group" aria-label={line} className="confirm-inline">
      <span>{line}</span>
      <button
        className="secondary"
        onClick={() => {
          setAsking(false);
          void send({ type: "MarkGone", playerId });
        }}
      >
        Yes, gone home
      </button>
      <button className="link" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </span>
  );
}

/** Beside a Player who has gone home, on the consoles: a mark, and Back, which puts them back in the Draw. */
export function GoneMark({ game, playerId, name, send }: { game: GameView; playerId: string; name: string; send: (c: Command) => unknown }) {
  if (!game.gone.includes(playerId)) return null;
  return (
    <>
      <span className="badge" title="Not drawn while they're gone">
        Gone home
      </span>{" "}
      {game.phase === "playing" && (
        <button className="link" aria-label={`Bring ${name} back`} title="Back after all? They go back in the random draw" onClick={() => void send({ type: "BringBack", playerId })}>
          Back
        </button>
      )}
    </>
  );
}

/**
 * Skip, on the Host's phone and laptop: one tap while there's nothing to undo. With a Pick that could still be undone,
 * it asks first, inline, since a Skip closes Undo: a Host never loses the Undo of a mistaken Pick to a quick Skip.
 */
export function SkipButton({
  game,
  playerId,
  name,
  send,
  className,
  title,
  children,
}: {
  game: GameView;
  playerId: string;
  name: string;
  send: (command: Command) => unknown;
  className: string;
  title?: string;
  children: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const skip = () => void send({ type: "Skip", playerId });
  if (!asking) {
    return (
      <button className={className} aria-label={`Skip ${name}`} title={title} onClick={() => (game.lastPick === null ? skip() : setAsking(true))}>
        {children}
      </button>
    );
  }
  const line = `Skip ${name}? (They'll be drawn again later; this closes Undo.)`;
  return (
    <span role="group" aria-label={line} className="confirm-inline">
      <span>{line}</span>
      <button
        className="secondary"
        onClick={() => {
          setAsking(false);
          skip();
        }}
      >
        Skip
      </button>
      <button className="link" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </span>
  );
}

/**
 * Who hasn't checked in, by name, each with Check in (they're here with their gift, or won't use their phone) and
 * Not playing: for the Host to call out the names and settle each one.
 */
function WaitingNames({ game, send, label }: { game: GameView; send: (c: Command) => Promise<unknown>; label: string }) {
  return (
    <ul className="check-in-waiting" aria-label={label}>
      {notCheckedIn(game).map((p) => (
        <li key={p.id}>
          <span>{p.name}</span>
          <button className="link" aria-label={`Check in ${p.name}`} onClick={() => void send({ type: "ConfirmPlayer", playerId: p.id })}>
            Check in
          </button>
          <button className="link danger" aria-label={`${p.name} isn't playing`} onClick={() => void send({ type: "RemovePlayer", playerId: p.id })}>
            Not playing
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * At the top of the Host's console for as long as the Game is under way and someone on the Roster hasn't checked in:
 * they're never drawn until they do, so the Host can ask partway through ("Sally, are you here?"), not only at the
 * start (Jim, 2026-12-15). Once the line has run out it's an alert: nobody is up, and without it the only thing left
 * to press is End Game, leaving them without a Gift (the last Player at a 51-Player party, 2026-12-13).
 */
export function NotCheckedInNote({ game, send }: { game: GameView; send: (c: Command) => Promise<unknown> }) {
  const out = notCheckedIn(game);
  if (game.phase !== "playing" || out.length === 0) return null;
  const stuck = game.active.length === 0 && game.onDeck.length === 0;
  const who = out.length === 1 ? `${out[0]!.name} hasn't` : `${people(out.length)} haven't`;
  return (
    <section className={`not-checked-in card stack${stuck ? " stuck" : ""}`} role={stuck ? "alert" : "region"} aria-label={stuck ? "Nobody is up" : "Not checked in"}>
      <p>
        <strong>{stuck ? `Nobody is up, but ${who} checked in yet.` : `${who} checked in yet, so won't be called.`}</strong>{" "}
        {stuck ? "Only Players who've checked in are drawn: check them in to call them up, or say they're not playing." : "Are they here? Check them in, or say they're not playing."}
      </p>
      <WaitingNames game={game} send={send} label="Not checked in yet" />
    </section>
  );
}
/** In a Player's row on the Host's console, once the Game is under way: they won't be drawn until they check in. */
export function NotCheckedInMark({ game, playerId, name, send }: { game: GameView; playerId: string; name: string; send: (c: Command) => Promise<unknown> }) {
  if (game.phase !== "playing" || !game.checkIn.waiting.includes(playerId)) return null;
  return (
    <>
      <span className="badge" title="Not drawn until they check in, on their phone or here">
        Not checked in
      </span>{" "}
      <button className="link" aria-label={`Check in ${name}`} onClick={() => void send({ type: "ConfirmPlayer", playerId })}>
        Check in
      </button>
    </>
  );
}
