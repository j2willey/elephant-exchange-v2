import { byName, nameKey } from "@elephant/rules";
import { useState } from "react";

/**
 * Names must differ to the ear, since the Host calls them out (Jim, 2026-12-11): the server refuses a second Jim
 * everywhere. Here, the Host's own boxes say so straight away, keeping what they typed so they can add an initial.
 */
export function rosterClash(players: readonly { name: string }[], typed: string): string | null {
  const key = nameKey(typed);
  const same = key ? players.find((p) => nameKey(p.name) === key) : undefined;
  if (!same) return null;
  const apart = /\s/.test(typed.trim()) ? "use more of the last name" : `add a last initial, like ${typed.trim()} W`;
  return `There's already a ${same.name} playing. To tell them apart, ${apart}.`;
}

export type NameOrder = "game" | "az";

/** The Players A to Z, so names that are close sit side by side; ties keep their order. */
export const playersAtoZ = <P extends { name: string }>(players: readonly P[]): P[] => [...players].sort((a, b) => byName(a.name, b.name));

/** How the Staff list the Players: the Game's own order (as added, then turn order), or A to Z. */
export function useNameOrder(): [NameOrder, (order: NameOrder) => void] {
  return useState<NameOrder>("game");
}

/** The two buttons that pick it, shown once there are enough Players for order to matter. */
export function NameOrderToggle({ order, onChange, setup }: { order: NameOrder; onChange: (order: NameOrder) => void; setup: boolean }) {
  return (
    <div className="gift-order" role="group" aria-label="Sort the Players">
      <span className="muted">Sort:</span>
      {(
        [
          ["game", setup ? "As added" : "Turn order"],
          ["az", "A–Z"],
        ] as const
      ).map(([value, label]) => (
        <button key={value} type="button" className="toggle" aria-pressed={order === value} onClick={() => onChange(value)}>
          {label}
        </button>
      ))}
    </div>
  );
}
