import { GiftFilter, matchesFilter } from "./GiftFilter.js";
import { canRemoveMidGame, LeftButton, SkipButton } from "./CheckIn.js";
import { StaffMark } from "./Cohosts.js";
import { useState, type FormEvent } from "react";
import type { Command } from "@elephant/rules";
import type { GameView } from "./api.js";
import { Countdown } from "./Countdown.js";

/** The phone console's card for the Turn under way, and the Final Round offer once every Turn is done (from GamePage). */

/** Offered once every Turn is done. The Final Round isn't mentioned before then. */
export function FinalRoundPanel({ game, send }: { game: GameView; send: (c: Command) => Promise<unknown> }) {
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

/** One active Player's Turn: open a Gift, steal one, or skip them. In the Final Round: keep, steal, or take. */
export function Turn({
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
  send: (c: Command) => Promise<unknown>;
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
    // Not saved (offline, say): what was typed comes back, to try again.
    if ((await send({ type: "OpenGift", playerId, giftId: crypto.randomUUID(), name: trimmed })) === false) setGift((now) => now || trimmed);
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
              <button key={g.id} className="secondary" onClick={() => send({ type: "Steal", playerId, giftId: g.id, ...(g.holderId ? { fromPlayerId: g.holderId } : {}) })}>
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
        {canRemoveMidGame(game, playerId) && (
          <LeftButton game={game} playerId={playerId} name={name} send={send}>
            {name} left
          </LeftButton>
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
