/**
 * Break-glass scaling over subdomains (docs/scale-plan.md, "One server per Game"): a second, independent droplet
 * (SERVER_TAG=b at https://party2.elephantexchange.app, say) takes new parties when this one is full. Two optional
 * settings, and with neither set nothing changes:
 * - OVERFLOW_URL: where a Host turned away as "too busy" can start their party instead.
 * - PEER_URLS: the other servers by tag (b=https://party2.elephantexchange.app,c=...), so a link to a Game another
 *   server holds (its id starts "b.") is sent there.
 */

/** An http(s) address without its trailing slash, or undefined if it isn't one. */
export function webAddress(raw: string): string | undefined {
  const trimmed = raw.trim().replace(/\/+$/, "");
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" || url.protocol === "http:" ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

/** OVERFLOW_URL: unset or empty for none; anything that isn't an http(s) address stops the server starting. */
export function parseOverflowUrl(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const url = webAddress(raw);
  if (!url) throw new Error(`OVERFLOW_URL must be an http:// or https:// address, not "${raw}"`);
  return url;
}

/** PEER_URLS: comma-separated tag=address pairs. One that doesn't make sense is skipped, with a warning. */
export function parsePeerUrls(raw: string | undefined, warn: (message: string) => void = console.warn): Record<string, string> {
  const peers: Record<string, string> = {};
  for (const pair of (raw ?? "").split(",")) {
    if (pair.trim() === "") continue;
    const [tag = "", ...rest] = pair.split("=");
    const url = webAddress(rest.join("="));
    if (!isServerTag(tag.trim()) || !url) {
      warn(`PEER_URLS: skipping "${pair.trim()}": write tag=https://host, the tag 1–8 lowercase letters or digits`);
      continue;
    }
    peers[tag.trim()] = url;
  }
  return peers;
}

/** A server's tag: what starts its Games' ids. */
export const isServerTag = (tag: string) => /^[a-z0-9]{1,8}$/.test(tag);

/** The server holding a Game, if its id's tag names one of the peers (never this server itself). */
export function peerOf(gameId: string, serverTag: string, peerUrls: Readonly<Record<string, string>>): string | undefined {
  const dot = gameId.indexOf(".");
  if (dot <= 0) return undefined;
  const tag = gameId.slice(0, dot);
  return tag !== serverTag && Object.hasOwn(peerUrls, tag) ? peerUrls[tag] : undefined;
}
