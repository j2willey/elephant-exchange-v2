/**
 * Check-in, in a Game made for later (docs/check-in-plan.md). On the day, the Host opens check-in as people arrive,
 * well before the start; everyone who signed up ahead confirms on their phone that they brought their gift. Only
 * those checked in are called, so nobody who forgot theirs takes a Gift from someone else.
 */
import { useState } from "react";
import type { Command } from "@elephant/rules";
import type { CommandResult, GameView, SharedGame, Viewer } from "./api.js";
import { useApi } from "./ApiContext.js";

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

/** The Players who haven't checked in, in Roster order. */
const notCheckedIn = (game: GameView) => game.players.filter((p) => game.checkIn.waiting.includes(p.id));

/**
 * The Host's way to begin, where Start game was: in a Game made for later, Open check-in first, as people arrive;
 * then Start game, which asks first if anyone hasn't checked in. The consoles show the CheckInList above it.
 */
export function StartControls({ game, send, openCheckIn }: { game: GameView; send: (c: Command) => Promise<void>; openCheckIn: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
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
  const start = () => {
    setAsking(false);
    void send({ type: "StartGame" });
  };
  return (
    <>
      {asking ? (
        <div className="stack start-anyway" role="group" aria-label="Start anyway?">
          <p>
            {people(waiting.length)} {waiting.length === 1 ? "hasn't" : "haven't"} checked in yet. They won't be called
            unless they check in. Start anyway?
          </p>
          <div className="inline">
            <button onClick={start}>Start anyway</button>
            <button className="secondary" onClick={() => setAsking(false)}>
              Not yet
            </button>
          </div>
        </div>
      ) : (
        <button disabled={ready < 2} onClick={() => (waiting.length > 0 ? setAsking(true) : start())}>
          Start game
        </button>
      )}
      {ready < 2 && <p className="muted hint">{open ? "At least 2 players need to check in to start." : "Add at least 2 players to start."}</p>}
    </>
  );
}

/**
 * For the Host and Co-hosts once check-in is open: how many have checked in, and who hasn't, each to check in by
 * hand (here with their gift, or no phone) or mark as not playing. Before the start it always shows the count;
 * after, only while someone still hasn't checked in.
 */
export function CheckInList({ game, send }: { game: GameView; send: (c: Command) => Promise<void> }) {
  const { open, waiting } = game.checkIn;
  if (!open || game.phase === "ended" || (game.phase !== "setup" && waiting.length === 0)) return null;
  const out = notCheckedIn(game);
  return (
    <section className="check-in-list stack" aria-label="Check-in">
      <p>
        <strong>
          Checked in: {game.players.length - waiting.length} of {game.players.length}
        </strong>
      </p>
      {out.length > 0 && (
        <>
          <p className="muted hint">Not checked in yet. Nobody is called until they check in, on their phone or here.</p>
          <ul className="check-in-waiting" aria-label="Not checked in yet">
            {out.map((p) => (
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
  const [failed, setFailed] = useState(false);
  const due = game.checkIn.open && game.phase !== "ended" && game.me !== null && game.checkIn.waiting.includes(game.me.playerId);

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
    if (!result.ok) return setFailed(true);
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
          That didn't go through. Please try again.
        </p>
      )}
    </section>
  );
}
