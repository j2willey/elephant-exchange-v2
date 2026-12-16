import { byName } from "@elephant/rules";
import { useState } from "react";
import type { GameView } from "./api.js";
import { canCallNext } from "./CheckIn.js";
import { playersAtoZ } from "./PlayerNames.js";

/**
 * The Players on a guest's phone (the 👥 Players tab): each with where they stand, so anyone can see at a glance who
 * has yet to pick and who's holding what (asked at a family game, 2026-12-14). Sorted with those still to pick first,
 * or A to Z. Also answers "have I been called yet?": everyone not called yet says so.
 */
export type GuestOrder = "toPick" | "az";

/** Where a Player stands, from first to pick to done: the order of "Still to pick first". */
type Standing = { rank: number; label: string; picked: boolean };

function standing(game: GameView, playerId: string): Standing {
  const gift = game.gifts.find((g) => g.holderId === playerId);
  if (game.active.includes(playerId)) return { rank: 0, label: "Up now", picked: false };
  if (game.onDeck.includes(playerId)) return { rank: 1, label: "On deck", picked: false };
  if (gift) return { rank: 4, label: `🎁 ${gift.name}`, picked: true };
  // Gone home before their turn: not still to pick, but no gift either.
  if (game.gone.includes(playerId)) return { rank: 5, label: "Gone home", picked: true };
  if (canCallNext(game, playerId)) return { rank: 2, label: "Not called yet", picked: false };
  if (game.phase === "playing" && game.checkIn.waiting.includes(playerId)) return { rank: 3, label: "Not checked in", picked: false };
  return { rank: 3, label: "", picked: false };
}

const orderKey = (gameId: string) => `guest-players-order:${gameId}`;

function useGuestOrder(gameId: string): [GuestOrder, (order: GuestOrder) => void] {
  const [order, setOrder] = useState<GuestOrder>(() => (sessionStorage.getItem(orderKey(gameId)) === "az" ? "az" : "toPick"));
  return [
    order,
    (next) => {
      sessionStorage.setItem(orderKey(gameId), next);
      setOrder(next);
    },
  ];
}

export function GuestPlayers({ game }: { game: GameView }) {
  const [order, setOrder] = useGuestOrder(game.id);
  const started = game.phase !== "setup";
  const myId = game.me?.playerId;
  const rows = game.players.map((p) => ({ ...p, ...(started ? standing(game, p.id) : { rank: 0, label: "", picked: false }) }));
  const toPick = rows.filter((r) => !r.picked).length;
  const withGift = rows.filter((r) => r.rank === 4).length;
  const sorted =
    started && order === "toPick" ? [...rows].sort((a, b) => a.rank - b.rank || byName(a.name, b.name)) : playersAtoZ(rows);

  return (
    <>
      {started && (
        <>
          <p className="muted guest-players-count" aria-live="polite">
            {toPick === 0 ? "Everyone has a gift." : `${toPick} still to pick · ${withGift} with a gift`}
          </p>
          <div className="gift-order" role="group" aria-label="Sort the Players">
            <span className="muted">Sort:</span>
            {(
              [
                ["toPick", "Still to pick first"],
                ["az", "A–Z"],
              ] as const
            ).map(([value, label]) => (
              <button key={value} type="button" className="toggle" aria-pressed={order === value} onClick={() => setOrder(value)}>
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      <ul className="roster guest-roster" aria-label="Players">
        {sorted.map((p) => (
          <li key={p.id} className={[p.picked ? "picked" : "", p.id === myId ? "me" : ""].join(" ").trim() || undefined}>
            <span>
              <span data-name>{p.name}</span>
              {p.id === myId && <span className="muted"> (you)</span>}
            </span>
            {p.label && <span className={p.rank < 2 ? "standing called" : "standing"}>{p.label}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}
