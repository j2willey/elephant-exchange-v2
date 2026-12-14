/**
 * Narrowing the Gifts to pick from while recording a Steal: in a big swap the Host shouldn't have to hunt through every
 * opened Gift. Matches a Gift's name or its holder's name, ignoring case.
 */
export function matchesFilter(query: string, ...texts: string[]): boolean {
  const q = query.trim().toLowerCase();
  return q === "" || texts.some((t) => t.toLowerCase().includes(q));
}

/** The filter box, labelled for the Gift or holder it matches. `autoFocus` only where picking a Steal on a laptop. */
export function GiftFilter({
  value,
  onChange,
  className,
  autoFocus,
  ref,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  autoFocus?: boolean;
  ref?: React.Ref<HTMLInputElement>;
}) {
  return (
    <input
      ref={ref}
      type="search"
      className={className ? `gift-filter ${className}` : "gift-filter"}
      aria-label="Filter gifts or holders"
      placeholder="Filter gifts or holders…"
      autoComplete="off"
      maxLength={100}
      autoFocus={autoFocus}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
