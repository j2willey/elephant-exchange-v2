import { useId } from "react";
import type { Command } from "@elephant/rules";
import type { GameView } from "./api.js";

/**
 * Undo, saying which Pick it means to take back: if another Host's Pick lands first, the server refuses it (Changed)
 * rather than taking back one nobody here saw.
 */
export function undoCommand(game: Pick<GameView, "lastPick">): Command {
  return game.lastPick ? { type: "Undo", expect: game.lastPick } : { type: "Undo" };
}

/** What an Undo would take back, in the Gift's and Players' current names ("Bob stole Mug from Ann"); null if nothing. */
export function undoSummary(game: Pick<GameView, "lastPick" | "players" | "gifts">): string | null {
  const pick = game.lastPick;
  if (!pick) return null;
  const nameOf = (playerId: string) => game.players.find((p) => p.id === playerId)?.name ?? "Someone";
  const gift = game.gifts.find((g) => g.id === pick.giftId)?.name ?? "a gift";
  switch (pick.kind) {
    case "open":
      return `${nameOf(pick.playerId)} opened ${gift}`;
    case "steal":
      return `${nameOf(pick.playerId)} stole ${gift} from ${nameOf(pick.fromPlayerId)}`;
    case "takeReturned":
      return `${nameOf(pick.playerId)} took ${gift} from the table`;
  }
}

/**
 * Undo, for the Host and Co-hosts: off when there's no Pick to take back (just after the start, or once undone), and
 * otherwise saying which Pick it takes back. Its words stay "Undo last pick", which the guided tour looks for.
 */
export function UndoButton({ game, onUndo, label = "Undo last pick" }: { game: GameView; onUndo: () => void; label?: string }) {
  const summary = undoSummary(game);
  const noteId = useId();
  return (
    <div className="undo">
      <button className="secondary" disabled={!summary} aria-describedby={summary ? noteId : undefined} title={summary ? `Undo: ${summary}` : "Nothing to undo yet"} onClick={onUndo}>
        {label}
      </button>
      {summary && (
        <span id={noteId} className="undo-note muted">
          Takes back: {summary}
        </span>
      )}
    </div>
  );
}
