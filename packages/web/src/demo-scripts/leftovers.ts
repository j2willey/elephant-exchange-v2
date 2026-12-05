/**
 * The guided tour's demo Games, remembered in this browser until the tour deletes them. Leaving the tour deletes its
 * Game, but closing the tab can't, and the Game was turning up in the visitor's Your Games as "Holiday Swap". Your
 * Games hides these, and deletes any left behind for an hour or more (a tour still open in another tab keeps its
 * own). The server deletes demo Games two days after their last move in any case.
 */
const KEY = "ee-tour-games";
const STALE_MS = 60 * 60_000;

type Kept = Record<string, number>;

function read(): Kept {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    return kept && typeof kept === "object" ? (kept as Kept) : {};
  } catch {
    return {};
  }
}

function write(kept: Kept) {
  try {
    if (Object.keys(kept).length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Private browsing and the like: the tour still works, its Game just isn't hidden.
  }
}

/** A tour made this Game (or played a step in it, which keeps it from looking left behind). */
export function rememberTourGame(id: string, now = Date.now()) {
  write({ ...read(), [id]: now });
}

/** The tour deleted this Game, or it's gone. */
export function forgetTourGame(id: string) {
  const kept = read();
  delete kept[id];
  write(kept);
}

/** Whether a tour made this Game. */
export function isTourGame(id: string): boolean {
  return id in read();
}

/** Tour Games left behind: not touched for an hour, so no tour is still showing them. */
export function staleTourGames(now = Date.now()): string[] {
  return Object.entries(read())
    .filter(([, at]) => now - at >= STALE_MS)
    .map(([id]) => id);
}
