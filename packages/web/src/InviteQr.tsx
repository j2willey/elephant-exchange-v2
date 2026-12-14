/**
 * The Game's QR code on a phone, so anyone who has the Game open can let someone else in the room scan it from
 * their phone: the same link the scoreboard's QR code opens, so it lets nobody in who couldn't get in already.
 */
import { useEffect, useMemo, useState } from "react";
import { renderSVG } from "uqr";
import type { GameView, SharedGame } from "./api.js";
import { useApi } from "./ApiContext.js";
import { WhenWhere } from "./Welcome.js";

/**
 * `accept`: takes the Game as the server has it now. The QR code waits for that, so a phone that dozed off before an
 * old party's Game ended (and never heard it end) finds out it's over instead of showing that Game's code.
 */
export function InviteQr({ game, accept, onClose }: { game: GameView; accept: (game: SharedGame) => void; onClose?: () => void }) {
  const url = `${window.location.origin}/games/${game.id}`;
  const qr = useMemo(() => `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(url, { border: 2 }))}`, [url]);
  const checked = useFreshGame(game.id, accept);
  useScreenAwake();
  const panel = (
    <section className="card invite-qr" aria-label="Invite">
      {/* Which party, big, so nobody scans one party's code at another. */}
      <p className="eyebrow">Inviting people to</p>
      <h2>{game.name}</h2>
      <WhenWhere game={game} />
      {!checked ? (
        <p className="muted" role="status">
          Checking the Game…
        </p>
      ) : game.phase === "ended" ? (
        <p role="status">This Game is over, so its QR code is closed.</p>
      ) : (
        <>
          <p className="muted">Scan to follow along, or join in</p>
          <img src={qr} alt="QR code to join this Game" />
          <p className="url">{url}</p>
          {game.keyword && (
            <p className="muted">
              Can't scan? Go to <strong>{window.location.host}</strong> and type <strong>{game.keyword}</strong>
            </p>
          )}
          <ShareLink game={game} url={url} />
        </>
      )}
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

/** Asks the server for the Game afresh; true once it has answered (or couldn't: then the copy on the phone stands). */
function useFreshGame(gameId: string, accept: (game: SharedGame) => void): boolean {
  const api = useApi();
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    let current = true;
    api.game(gameId).then(
      (loaded) => {
        if (!current) return;
        if (loaded) accept(loaded);
        setChecked(true);
      },
      () => current && setChecked(true),
    );
    return () => {
      current = false;
    };
  }, [api, gameId, accept]);
  return checked;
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
