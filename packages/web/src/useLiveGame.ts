import { useCallback, useEffect, useRef, useState } from "react";
import type { Connection, GameView, SharedGame, Viewer } from "./api.js";
import { useApi } from "./ApiContext.js";

/**
 * Whether copy `a` of a Game is newer than copy `b`. The version rises with every Pick but not with a change of
 * setting (a color, the big screen, the vote), so between copies of the same version the one the server sent later
 * is newer: each copy carries the server's time when it was sent.
 */
export const newer = (a: Pick<SharedGame, "version" | "clock">, b: Pick<SharedGame, "version" | "clock">) =>
  a.version > b.version || (a.version === b.version && a.clock.now > b.clock.now);

/**
 * The Game, kept current: loaded once (which also says who the viewer is), then updated live.
 * Copies arrive both from live updates and from this screen's own requests, in no guaranteed order,
 * so an older copy never replaces a newer one (see `newer`).
 * Returns "loading" at first, null if there's no such Game, and a function to accept a copy from a request
 * (with anything new about the viewer, such as the Player they just joined as; null for the Game when only the
 * viewer changed, since a copy at the same version could be older than one already shown), and a count that rises whenever
 * the Feed changes, for whoever shows it to reload it, and another that rises whenever who co-hosts changes. Last,
 * whether the live connection is up to date: "reconnecting" while it's down, so a screen never looks live while stale.
 */
export function useLiveGame(
  id: string,
): [GameView | null | "loading", (game: SharedGame | null, viewer?: Partial<Viewer>) => void, number, number, Connection] {
  const api = useApi();
  const [game, setGame] = useState<GameView | null | "loading">("loading");
  const [feedChanges, setFeedChanges] = useState(0);
  const [staffChanges, setStaffChanges] = useState(0);
  const [connection, setConnection] = useState<Connection>("connected");
  // A live copy that comes before the first load has said who's looking: shown then, it would draw a Host the
  // guests' page for a moment, so it waits for the load, which shows it instead if it's as new or newer. Held in a
  // ref, not a state update, since React may run those later, out of order with the load.
  const early = useRef<SharedGame | null>(null);
  const viewerKnown = useRef(false);

  const accept = useCallback((next: SharedGame | null, viewer: Partial<Viewer> = {}) => {
    if (!viewerKnown.current && next !== null && Object.keys(viewer).length === 0) {
      if (!early.current || !newer(early.current, next)) early.current = next;
      return;
    }
    setGame((prev) => {
      const known = prev !== "loading" && prev !== null ? prev : undefined;
      // Something new about the viewer only (such as their vote): the Game itself comes from live updates.
      if (next === null) return known ? { ...known, ...viewer } : prev;
      const who: Viewer = {
        role: known?.role ?? null,
        me: known?.me ?? null,
        myName: known?.myName ?? null,
        muted: known?.muted ?? false,
        mutedSeconds: known?.mutedSeconds ?? null,
        myVote: known?.myVote ?? null,
        asking: known?.asking ?? false,
        ...viewer,
      };
      if (known && newer(known, next)) return { ...known, ...who };
      return { ...next, ...who };
    });
  }, []);

  // Someone waiting for the Host to add them as a Player: when the Staff's data changes (as it does when the Host
  // answers), this phone asks again who it is. Only then, so a busy party's phones don't all reload at every change.
  const asking = useRef(false);
  asking.current = game !== "loading" && game !== null && game.asking;
  // Someone signed in and watching, but not a Player: when the Host puts an email on the guest list, it may be theirs,
  // so this phone asks again who it is. Only they do, and only then, so a big party's phones don't all reload.
  const mayBeOnGuestList = useRef(false);
  mayBeOnGuestList.current = game !== "loading" && game !== null && game.me === null && game.myName !== null;

  useEffect(() => {
    let current = true;
    // A new Game (or the page opening): who's looking isn't known for it until its first load.
    viewerKnown.current = false;
    early.current = null;
    setConnection("connected");
    const load = () =>
      api.game(id).then((loaded) => {
        if (!current) return;
        if (!loaded) return setGame(null);
        const waiting = early.current;
        early.current = null;
        viewerKnown.current = true;
        setGame((prev) => {
          if (prev === "loading" && waiting && !newer(loaded, waiting)) {
            const { role, me, myName, muted, mutedSeconds, myVote, asking } = loaded;
            return { ...waiting, role, me, myName, muted, mutedSeconds, myVote, asking };
          }
          const known = prev !== "loading" && prev !== null ? prev : undefined;
          // A live update may already have brought something as new or newer: keep that, but take the viewer from
          // here. This answer is a one-off snapshot that may have been on its way a while; the live connection sends a
          // copy after every change, so on a tie the copy already shown is kept.
          if (!known || newer(loaded, known)) return loaded;
          const { role, me, myName, muted, mutedSeconds, myVote, asking } = loaded;
          return { ...known, role, me, myName, muted, mutedSeconds, myVote, asking };
        });
      }, retry);
    // The page waits for the first load (see `early`), so a failed one is tried again until it answers.
    let retrying: ReturnType<typeof setTimeout> | undefined;
    function retry() {
      if (current && !viewerKnown.current) retrying = setTimeout(() => void load(), 2000);
    }
    void load();
    const stop = api.watch(
      id,
      (next) => current && accept(next),
      () => current && setGame(null),
      () => current && setFeedChanges((n) => n + 1),
      () => {
        if (!current) return;
        setStaffChanges((n) => n + 1);
        if (asking.current) void load();
      },
      (next) => current && setConnection(next),
      () => {
        if (current && mayBeOnGuestList.current) void load();
      },
    );
    return () => {
      current = false;
      clearTimeout(retrying);
      stop();
    };
  }, [api, id, accept]);

  // Muted for a while: posting comes back by itself when the time is up (the server says how long is left).
  const mutedSeconds = game !== "loading" && game !== null && game.muted ? game.mutedSeconds : null;
  useEffect(() => {
    if (mutedSeconds === null) return;
    const timer = setTimeout(() => accept(null, { muted: false, mutedSeconds: null }), mutedSeconds * 1000);
    return () => clearTimeout(timer);
  }, [mutedSeconds, accept]);

  return [game, accept, feedChanges, staffChanges, connection];
}
