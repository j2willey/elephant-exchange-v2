/**
 * Narrowing the Gifts to pick from while recording a Steal: in a big swap the Host shouldn't have to hunt through every
 * opened Gift. Matches a Gift's name or its holder's name, ignoring case.
 */
export function matchesFilter(query: string, ...texts: string[]): boolean {
  const q = query.trim().toLowerCase();
  return q === "" || texts.some((t) => t.toLowerCase().includes(q));
}

/** The filter box, labelled for the Gift or holder it matches. */
export function GiftFilter({ value, onChange, className }: { value: string; onChange: (value: string) => void; className?: string }) {
  return (
    <input
      type="search"
      className={className ? `gift-filter ${className}` : "gift-filter"}
      aria-label="Filter gifts or holders"
      placeholder="Filter gifts or holders…"
      autoComplete="off"
      maxLength={100}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
