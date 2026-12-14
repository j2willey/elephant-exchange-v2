/**
 * Party keywords: a short word the Host picks ("Sacklan") that a guest types on the front page to reach the Game,
 * for anyone who can't scan the QR code or type out the Game's long link (a locked-down work phone, say). Finding
 * the Game is all a keyword does: the guest still signs in with their email as before, and the Game's link already
 * let in anyone who had it, so a keyword lets in nobody who couldn't get in already.
 *
 * A keyword is one Game's while that Game is live: from when the Host sets it until the Game ends, and at most
 * KEYWORD_DAYS after it was set, so a Game made and forgotten doesn't keep a good word forever. Then any Host may
 * take it. Typed as the ear hears it: case, accents, spaces and punctuation don't count ("Sack-Lan" is "sacklan").
 */

/** How long a keyword stays a Game's if the Game never ends: a party made weeks ahead still keeps its word. */
export const KEYWORD_DAYS = 60;
export const KEYWORD_MS = KEYWORD_DAYS * 24 * 60 * 60_000;

/** The fewest letters and digits a keyword has: short ones are easy to guess, and to mix up with another party's. */
export const KEYWORD_MIN = 4;
export const KEYWORD_MAX = 24;

/** Wrong guesses one address may make in an hour before it's told to wait: a whole party on the venue's Wi-Fi gets theirs right. */
export const KEYWORD_MISSES_PER_HOUR = 30;

/** A keyword as it's matched: lower case, accents off, letters and digits only. */
export function keywordKey(keyword: string): string {
  return keyword
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Why a keyword can't be used, in the Host's terms, or null if it can. "" (no keyword) is always fine. */
export function keywordProblem(keyword: string): string | null {
  const trimmed = keyword.trim();
  if (trimmed === "") return null;
  if (trimmed.length > KEYWORD_MAX) return `Keep it to ${KEYWORD_MAX} characters or fewer`;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} '’-]*$/u.test(trimmed)) return "Use letters and numbers (spaces and dashes are fine)";
  if (keywordKey(trimmed).length < KEYWORD_MIN) return `Use at least ${KEYWORD_MIN} letters or numbers, so it's hard to guess`;
  return null;
}
