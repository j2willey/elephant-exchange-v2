import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { GameView } from "./api.js";
import { useApi } from "./ApiContext.js";
import { PitchForm } from "./Pitch.js";

type Opened = { id: string; name: string };

/**
 * The Gift this phone's Player just opened, while the phone is open on the Game: so they can be nudged to Pitch it.
 * Only a fresh open seen live (not a Gift already in hand when the page loads, and not one they stole), once per Gift.
 */
export function useJustOpened(game: GameView): [Opened | null, () => void] {
  const myId = game.me?.playerId;
  const fresh = myId === undefined ? undefined : game.gifts.find(
          (g) => g.holderId === myId && g.history.length === 1 && g.history[0]!.kind === "opened" && g.history[0]!.playerId === myId,
        );
  const seen = useRef<string | null | undefined>(undefined);
  const [opened, setOpened] = useState<Opened | null>(null);
  const key = (giftId: string) => `ee-pitch-nudge:${game.id}:${giftId}`;

  useEffect(() => {
    const now = fresh?.id ?? null;
    const before = seen.current;
    seen.current = now;
    // The first look is what was already in hand when the page opened: no nudge for that.
    if (before === undefined || now === null || now === before || !fresh) return;
    if (game.phase !== "playing" && game.phase !== "finalRound") return;
    // A demo's made-up Players open their Gifts on cue: a dialog over the demo page would only be in the way.
    if (game.demo) return;
    try {
      if (localStorage.getItem(key(now)) === "1") return;
    } catch {
      // Private mode: nudge anyway, at most once while the page is open.
    }
    setOpened({ id: fresh.id, name: fresh.name });
  }, [fresh?.id, game.phase, game.demo]);

  function done() {
    if (opened) {
      try {
        localStorage.setItem(key(opened.id), "1");
      } catch {
        // Nothing to remember it in; it's closed for now.
      }
    }
    setOpened(null);
  }
  return [opened, done];
}

/**
 * Just opened a Gift: "Not the gift you were hoping for?" A nudge to write its Pitch, which goes to the Chat, and
 * maybe tempt someone to steal it. The Pitch can be written right here, or the nudge closed.
 */
export function PitchNudge({ game, gift, onClose, onPitched }: { game: GameView; gift: Opened; onClose: () => void; onPitched: () => void }) {
  const api = useApi();
  const [writing, setWriting] = useState(false);
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Posting is off for now: nothing to nudge toward.
  if (game.moderation === "paused" || game.muted) return null;

  return createPortal(
    <div className="viewer-backdrop" onClick={onClose}>
      <div className="viewer card pitch-nudge" role="dialog" aria-modal="true" aria-label="Pitch your gift" onClick={(e) => e.stopPropagation()}>
        <div className="viewer-top">
          <h2>Not the gift you were hoping for?</h2>
          <button ref={close} type="button" className="link" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        {writing ? (
          <PitchForm
            label={`Your pitch for ${gift.name}`}
            onCancel={() => setWriting(false)}
            onSave={async (change) => {
              const result = await api.setPitch(game.id, gift.id, change);
              if (result === "saved") onPitched();
              return result;
            }}
          />
        ) : (
          <>
            <p>
              Make a creative pitch about how <strong>GREAT</strong> your <strong>{gift.name}</strong> is and post it to the Chat.
              Maybe somebody will steal it!
            </p>
            <div className="inline">
              <button type="button" onClick={() => setWriting(true)}>
                🎤 Pitch it
              </button>
              <button type="button" className="secondary" onClick={onClose}>
                Not now
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
