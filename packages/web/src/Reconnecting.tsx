import type { Connection } from "./api.js";
import { useOnline } from "./Offline.js";

/**
 * A small, calm pill while the live connection is down (flaky Wi-Fi): what's on screen may be out of date. Gone by
 * itself once the connection is back and caught up. `corner` pins it out of the way, for the big screen. When the
 * phone itself has no network, it says so, since posts and reactions won't send until it's back.
 */
export function Reconnecting({ connection, corner = false }: { connection: Connection; corner?: boolean }) {
  const online = useOnline();
  if (connection !== "reconnecting" && online) return null;
  return (
    <p role="status" aria-label="Connection" className={corner ? "reconnecting reconnecting-corner" : "reconnecting"}>
      {online ? "Reconnecting…" : "No connection. Reconnecting…"}
    </p>
  );
}
