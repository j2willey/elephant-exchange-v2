import type { GameView } from "./api.js";

/**
 * The On Deck line, split for showing: `next` are up as soon as a Turn ends (one for each Turn running at once; the
 * Final Round takes one at a time), and `later` is the heads-up after them. The rules draw one more than there are
 * slots, so with 1 slot it's up now, next, then one more; with 2 slots, two up now, the next two, then one more.
 */
export function deckLine(game: Pick<GameView, "onDeck" | "phase" | "settings">): { next: string[]; later: string[] } {
  const slots = game.phase === "finalRound" ? 1 : Math.max(1, game.settings.activeSlots);
  return { next: game.onDeck.slice(0, slots), later: game.onDeck.slice(slots) };
}

/** Where a Player stands in the line: up now, next (On Deck), soon (the heads-up after that), or none of those. */
export function placeInLine(game: Pick<GameView, "active" | "onDeck" | "phase" | "settings">, playerId: string | undefined): "turn" | "deck" | "soon" | null {
  if (playerId === undefined) return null;
  if (game.active.includes(playerId)) return "turn";
  const { next, later } = deckLine(game);
  if (next.includes(playerId)) return "deck";
  if (later.includes(playerId)) return "soon";
  return null;
}
