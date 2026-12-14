import { useEffect, useState } from "react";
import type { Connection } from "./api.js";

/** Whether the browser thinks it has a network at all (false when Wi-Fi is off or the hotspot is gone). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

/**
 * For the Host and Co-hosts: a loud bar, pinned to the top of the window, while changes can't be saved. At the first
 * live game (2026-12-13) the laptop's phone hotspot dropped and nothing said so: Opens and Steals just didn't take.
 * Shown while the live connection is down or the browser is offline, and after a change that didn't reach the
 * server (`unsaved`), until the next change is saved or it's dismissed. Guests keep the calm Reconnecting pill.
 */
export function StaffOffline({ connection, unsaved, onDismiss }: { connection: Connection; unsaved: boolean; onDismiss: () => void }) {
  const online = useOnline();
  const down = !online || connection === "reconnecting";
  if (!down && !unsaved) return null;
  return (
    <div role="alert" aria-label="Not connected" className="staff-offline">
      <p>
        <strong>⚠️ {down ? "No internet connection." : "Your last change was not saved."}</strong>{" "}
        {down
          ? "Changes made now won't be saved. Check this device's Wi-Fi or hotspot; this bar goes away by itself once it's back."
          : "This device couldn't reach Elephant Exchange. Check that it's on, then make the change again."}
      </p>
      {!down && (
        <button type="button" className="secondary" onClick={onDismiss}>
          OK
        </button>
      )}
    </div>
  );
}
