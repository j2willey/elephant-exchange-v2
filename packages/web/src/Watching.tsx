/**
 * For the Host and Co-hosts: who's watching, signed in but not playing (a Guest), by the name they go by here. Before
 * the start, while people arrive, the whole list shows; once the Game is under way it folds away to a count.
 */
import { useEffect, useState } from "react";
import type { GameView, Watcher } from "./api.js";
import { useApi } from "./ApiContext.js";

/** Who's watching, kept current: asked again whenever the Staff's data changes (someone new opens it, or gives a name). */
export function useWatchers(game: GameView | null | "loading", changes: number): Watcher[] {
  const api = useApi();
  const [list, setList] = useState<Watcher[]>([]);
  const ready = game !== null && game !== "loading";
  const id = ready ? game.id : "";
  const runs = ready && game.role !== null;
  const players = ready ? game.players.length : 0;

  useEffect(() => {
    if (!runs) return setList([]);
    let current = true;
    api.watchers(id).then(
      (l) => current && setList(l),
      () => {}, // keep what we had
    );
    return () => {
      current = false;
    };
  }, [api, id, runs, changes, players]);

  return list;
}

/** Who's watching, by name, and how many haven't given one yet. */
export function Watching({ game, watchers }: { game: GameView; watchers: Watcher[] }) {
  if (game.phase === "ended") return null;
  const named = watchers.filter((w) => w.name !== null);
  const unnamed = watchers.length - named.length;
  const heading = `Watching (${watchers.length})`;
  const names =
    watchers.length === 0 ? (
      <p className="muted hint">Nobody yet. People who scan the QR code to follow along, without playing, show up here.</p>
    ) : (
      <>
        {named.length > 0 && (
          <ul className="watching" aria-label="Watching">
            {named.map((w) => (
              <li key={w.key}>{w.name}</li>
            ))}
          </ul>
        )}
        {unnamed > 0 && <p className="muted hint">{unnamed === 1 ? "1 more hasn't" : `${unnamed} more haven't`} given a name yet.</p>}
      </>
    );
  // While people arrive, everyone's in view; once the swap is under way, the Players matter, so it folds to a count.
  if (game.phase === "setup")
    return (
      <section className="watching-list" aria-label={heading}>
        <h3>{heading}</h3>
        {names}
      </section>
    );
  return (
    <details className="watching-list">
      <summary>{heading}</summary>
      {names}
    </details>
  );
}

/**
 * For the Host and Co-hosts: the numbers that matter while people arrive. How many are Players, how many wait in the
 * waiting room (a Game where the Host lets the Players in), and how many are watching.
 */
export function Headcount({ game, waiting, watchers }: { game: GameView; waiting: number; watchers: number }) {
  if (game.role === null || game.phase === "ended") return null;
  const players = game.players.length;
  return (
    <p className="headcount" aria-label="Headcount">
      <span>🎁 {players} playing</span>
      {game.rosterMode !== "self" && <span>⏳ {waiting} in the waiting room</span>}
      <span>👓 {watchers} watching</span>
    </p>
  );
}
