import type { GameView } from "./api.js";

type Gift = GameView["gifts"][number];

const said: Record<Gift["history"][number]["kind"], string> = {
  opened: "Opened by",
  stolen: "Stolen by",
  returned: "Put back by",
  taken: "Taken by",
};

/**
 * A Gift's chain of custody in a line: "Opened by Ann → Stolen by Bob → ❄️ Frozen", in the Players' names as they
 * are now (a rename shows at once).
 */
export function journeyLine(game: Pick<GameView, "players">, gift: Pick<Gift, "history" | "frozen">): string {
  const nameOf = (id: string) => game.players.find((p) => p.id === id)?.name ?? "Someone";
  // `?? []`: a copy of a Game from before journeys were kept (a tab open across a deploy) has none to show.
  const steps = (gift.history ?? []).map((step) => `${said[step.kind]} ${nameOf(step.playerId)}`);
  if (gift.frozen) steps.push("❄️ Frozen");
  return steps.join(" → ");
}

/** How many different Players have held it. */
const hands = (gift: Pick<Gift, "history">) => new Set((gift.history ?? []).map((s) => s.playerId)).size;

/**
 * Under a Gift in a list, once it's changed hands: "Journey (3 hands)", which opens to the whole chain. Nothing for a
 * Gift still with whoever opened it.
 */
export function GiftJourney({ game, gift }: { game: Pick<GameView, "players">; gift: Pick<Gift, "name" | "history" | "frozen"> }) {
  if ((gift.history ?? []).length <= 1) return null;
  const n = hands(gift);
  return (
    <details className="gift-journey" aria-label={`Journey of ${gift.name}`}>
      <summary>
        Journey ({n} {n === 1 ? "hand" : "hands"})
      </summary>
      <span>{journeyLine(game, gift)}</span>
    </details>
  );
}
