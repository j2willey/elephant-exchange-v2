import { useEffect, useState } from "react";
import type { GameView } from "./api.js";
import { useServerTime } from "./Countdown.js";

/** How often the minutes are worked out again between copies of the Game. */
const TICK_MS = 15_000;

/**
 * For the Host and Co-hosts during play: how far along the swap is, at a glance ("Turn 18 of 50 · 29 picks · 4 frozen ·
 * 32 min"), so a time-boxed party can decide to call two Players at once or tighten the timer. Small, beside the Turns.
 */
export function Pacing({ game }: { game: GameView }) {
  const serverNow = useServerTime(game.clock.now);
  const [, setTick] = useState(0);
  useEffect(() => {
    const ticking = setInterval(() => setTick((t) => t + 1), TICK_MS);
    return () => clearInterval(ticking);
  }, []);
  if (game.phase !== "playing" && game.phase !== "finalRound") return null;

  // Players still to check in (or, from a guest list, to confirm their gift) won't be called, so they aren't counted
  // (unless nobody has yet, which would read "of 0"), and nor are those who have gone home.
  const checkedIn = game.players.filter((p) => !game.checkIn.waiting.includes(p.id) && !game.gone.includes(p.id)).length;
  const players = checkedIn > 0 ? checkedIn : game.players.length;
  const turn = Math.min(game.gifts.length + (game.active.length > 0 ? 1 : 0), players);
  const frozen = game.gifts.filter((g) => g.frozen).length;
  const minutes = game.startedAt === null ? null : Math.floor(Math.max(0, serverNow() - game.startedAt) / 60_000);
  const parts = [
    game.phase === "finalRound" ? "Final Round" : `Turn ${Math.max(turn, 1)} of ${players}`,
    `${game.picks} ${game.picks === 1 ? "pick" : "picks"}`,
    ...(game.settings.maxSteals > 0 ? [`${frozen} frozen`] : []),
    ...(minutes === null ? [] : [`${minutes} min`]),
  ];
  return (
    <p className="pacing" role="note" aria-label="Pacing">
      {parts.join(" · ")}
    </p>
  );
}
