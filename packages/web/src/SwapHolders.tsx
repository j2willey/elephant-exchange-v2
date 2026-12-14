import { useState } from "react";
import { createPortal } from "react-dom";
import type { Command } from "@elephant/rules";
import type { GameView } from "./api.js";
import { GiftFilter, matchesFilter } from "./GiftFilter.js";

type Gift = GameView["gifts"][number];

/**
 * Whether a Gift can have its holder swapped: it has one (not on the table), and someone else holds a Gift to swap
 * with. For the Host and Co-hosts only.
 */
export function canSwap(game: GameView, gift: Gift): boolean {
  return gift.holderId !== null && game.gifts.some((g) => g.id !== gift.id && g.holderId !== null);
}

/**
 * Swap holders, for a Gift recorded to the wrong Player, perhaps several turns back (the first live game, 2026-12-13:
 * a fast end, a Gift entered for the wrong person). Undo would mean replaying every Pick since; this puts it right in
 * one step. The Host picks who really has the Gift, and the two Players trade: each now holds the other's, as if it
 * had been recorded right. It isn't a Pick, so nobody's turn changes and Undo doesn't take it back.
 */
export function SwapHoldersButton({
  game,
  gift,
  send,
  error,
  className = "link",
}: {
  game: GameView;
  gift: Gift;
  /** Makes the change: true once saved; when it isn't, the reason is in `error`. */
  send: (command: Command) => Promise<boolean>;
  error: string | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!canSwap(game, gift)) return null;
  return (
    <>
      <button type="button" className={className} aria-label={`Swap holders: ${gift.name}`} title="Recorded to the wrong person? Swap holders" onClick={() => setOpen(true)}>
        ⇄
      </button>
      {/* On the page itself: inside a Gift's row it would take the row's styles. */}
      {open && createPortal(<SwapHoldersDialog game={game} gift={gift} send={send} error={error} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function SwapHoldersDialog({ game, gift, send, error, onClose }: { game: GameView; gift: Gift; send: (command: Command) => Promise<boolean>; error: string | null; onClose: () => void }) {
  const nameOf = (id: string | null) => game.players.find((p) => p.id === id)?.name ?? "?";
  const [filter, setFilter] = useState("");
  // Who the Host picked, with the holders as this console showed them then: the server refuses the swap if either moved.
  const [picked, setPicked] = useState<{ other: Gift; holderId: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const live = game.gifts.find((g) => g.id === gift.id) ?? gift;
  const others = game.gifts.filter((g) => g.id !== live.id && g.holderId !== null);
  const listed = others.filter((g) => matchesFilter(filter, nameOf(g.holderId), g.name));

  async function swap() {
    if (!picked || saving) return;
    setSaving(true);
    const saved = await send({ type: "SwapHolders", giftId: live.id, holderId: picked.holderId, otherGiftId: picked.other.id, otherHolderId: picked.other.holderId! });
    setSaving(false);
    if (saved) onClose();
    else {
      // Refused (another Host moved one of them) or not sent: say why, and start again from who holds what now.
      setFailed(true);
      setPicked(null);
    }
  }

  return (
    <div className="lc-overlay" onClick={() => !saving && onClose()}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Swap holders: ${live.name}`}
        className="card lc-dialog swap-holders"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && !saving && onClose()}
      >
        <h2>⇄ Swap holders</h2>
        {picked === null ? (
          <>
            <p>
              <strong>{live.name}</strong> is recorded with <strong>{nameOf(live.holderId)}</strong>. Who really has it?
            </p>
            {failed && error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <GiftFilter value={filter} onChange={setFilter} autoFocus />
            <ul className="swap-list" aria-label="Who really has it">
              {listed.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setFailed(false);
                      setPicked({ other: g, holderId: live.holderId! });
                    }}
                  >
                    <strong>{nameOf(g.holderId)}</strong> <span className="muted">has {g.name}</span>
                  </button>
                </li>
              ))}
              {listed.length === 0 && <li className="muted">Nobody matches.</li>}
            </ul>
            <p className="muted hint">For a mistake just made, Undo last pick is simpler.</p>
            <div className="inline">
              <button type="button" className="secondary" onClick={onClose}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              <strong>{nameOf(picked.other.holderId)}</strong> gets <strong>{live.name}</strong>, and <strong>{nameOf(picked.holderId)}</strong> gets{" "}
              <strong>{picked.other.name}</strong>.
            </p>
            <p className="muted hint">
              Each Gift keeps its steal count. Nobody's turn changes, and Undo won't take this back: swap again to change it.
            </p>
            <div className="inline">
              <button type="button" className="secondary" disabled={saving} onClick={() => setPicked(null)}>
                Back
              </button>
              <button type="button" disabled={saving} onClick={() => void swap()} autoFocus>
                {saving ? "Swapping…" : "Swap them"}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
