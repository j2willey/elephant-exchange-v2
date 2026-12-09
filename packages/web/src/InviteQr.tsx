/**
 * The Game's QR code on a phone, so anyone who has the Game open can let someone else in the room scan it from
 * their phone: the same link the scoreboard's QR code opens, so it lets nobody in who couldn't get in already.
 */
import { useEffect, useMemo, useState } from "react";
import { renderSVG } from "uqr";
import type { GameView } from "./api.js";

export function InviteQr({ game, onClose }: { game: GameView; onClose?: () => void }) {
  const url = `${window.location.origin}/games/${game.id}`;
  const qr = useMemo(() => `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(url, { border: 2 }))}`, [url]);
  useScreenAwake();
  const panel = (
    <section className="card invite-qr" aria-label="Invite">
      {/* A guest's tab has the name in the header above; the Host's pop-up covers it. */}
      {onClose && <h2>{game.name}</h2>}
      <p className="muted">Scan to follow along, or join in</p>
      <img src={qr} alt="QR code to join this Game" />
      <p className="url">{url}</p>
      <ShareLink game={game} url={url} />
      {onClose && (
        <button type="button" className="secondary" onClick={onClose}>
          Done
        </button>
      )}
    </section>
  );
  if (!onClose) return panel;
  return (
    <div className="lc-overlay invite-qr-overlay" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Invite" onClick={(e) => e.stopPropagation()}>
        {panel}
      </div>
    </div>
  );
}

/** For someone across the room or not here yet: the phone's own share sheet where there is one, otherwise copied. */
function ShareLink({ game, url }: { game: GameView; url: string }) {
  const [note, setNote] = useState<string | null>(null);
  const text = `Join ${game.name}, our White Elephant gift swap, on Elephant Exchange:`;
  async function share() {
    setNote(null);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text, url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return; // they changed their mind
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setNote("Link copied, ready to paste.");
    } catch {
      setNote("This browser can't share or copy. Copy the link above?");
    }
  }
  return (
    <>
      <button type="button" className="secondary" onClick={() => void share()}>
        Share link
      </button>
      {note && (
        <p className="muted" role="status">
          {note}
        </p>
      )}
    </>
  );
}

/** Keeps the phone's screen from dimming while the QR code is up, where the browser can (it can't brighten it). */
function useScreenAwake() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const take = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then(
        (l) => {
          if (gone) void l.release();
          else lock = l;
        },
        () => {}, // not allowed here (low battery, an old browser): the screen dims as usual
      );
    };
    take();
    // A phone lets go of the lock when the page is hidden; take it again on coming back.
    document.addEventListener("visibilitychange", take);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release();
    };
  }, []);
}
