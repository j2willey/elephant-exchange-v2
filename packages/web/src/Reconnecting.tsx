import type { Connection } from "./api.js";

/**
 * A small, calm pill while the live connection is down (flaky Wi-Fi): what's on screen may be out of date. Gone by
 * itself once the connection is back and caught up. `corner` pins it out of the way, for the big screen.
 */
export function Reconnecting({ connection, corner = false }: { connection: Connection; corner?: boolean }) {
  if (connection !== "reconnecting") return null;
  return (
    <p role="status" aria-label="Connection" className={corner ? "reconnecting reconnecting-corner" : "reconnecting"}>
      Reconnecting…
    </p>
  );
}
