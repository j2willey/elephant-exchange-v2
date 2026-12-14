/**
 * Jim's three things that make a gift swap go well, done before the party: set the Game up ahead of time, send the
 * link, and bring a few extra gifts (optional, but recommended). In the Host's Guide (linked from the front page) for Hosts to come, and on a new
 * Game's console (BeforeTheParty) where a Host can act on them. Wording: the app adds to the party; phones are optional.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { GameView } from "./api.js";
import { useApi } from "./ApiContext.js";
import { RemindMe } from "./RemindMe.js";
import { CopyInvitation } from "./Welcome.js";

export const TIPS = [
  {
    icon: "📝",
    title: "Set up the Game ahead of time",
    short: "Choose \"Later\", add when and where, and paste in your guest list.",
    body: "Create it a few days before the party, choosing \"Later\" for when the swap is, and add When & where (\"Fri Dec 12, 10 am · Conference room B\" or \"Sat Dec 20, 6 pm · Elks Lodge banquet room\"). Choose the settings for your crowd: a relaxed group may enjoy 3 or 4 Steals per gift and lots of back-and-forth, while 1 or 2 keeps it short when everyone needs to get back to work, or the room is big and the evening is long. Paste in the guest list now, so on the day you can start on time.",
  },
  {
    icon: "🔗",
    title: "Send the link",
    short: "In your own email or team chat. Guests can sign up ahead if they'd like to.",
    body: "Send the Game's link to your guests: in your own email, your team chat or the department list. Guests who'd like to can open it on their phones ahead of time and sign up; they'll see when and where it starts, and the Game waits until you start it. On the day, open check-in as people arrive, well before you start: each one confirms on their phone that they brought their gift, so someone who left it at home watches instead of taking a gift from someone else.",
  },
  {
    icon: "🎁",
    title: "Optional, but recommended: bring 2 to 5 extra gifts",
    short:
      "After the Worst Gift Vote, the holders of the worst gifts pick from the extras, so nobody goes home stuck with the one gift nobody wanted, and everyone leaves with a good memory of the swap. A spare also covers anyone who forgot.",
    body: "Not required, but they're there so everyone has a good time. Someone who chose with care (and maybe spent $40 against a $20 budget) can end up with the last-minute air freshener. After the Worst Gift Vote, let the holders of the worst gifts pick from the extras, so nobody goes home stuck with the one gift nobody wanted, and everyone leaves with a good memory of the swap. And if someone forgot a gift, an extra one lets them play instead of watching from the sidelines.",
  },
] as const;

/** The three, as a numbered list. `actions` adds a Host's buttons under a step, by its index. */
export function TipList({ actions = {} }: { actions?: Partial<Record<number, ReactNode>> }) {
  return (
    <ol className="host-tips">
      {TIPS.map((t, i) => (
        <li key={t.title}>
          <span className="host-tip-icon" aria-hidden="true">
            {t.icon}
          </span>
          <div>
            <strong>{t.title}.</strong> {t.body}
            {actions[i] && <div className="inline host-tip-actions">{actions[i]}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The three in a sentence or two each, numbered: beside the sign-in form for someone about to host. */
export function ShortTipList() {
  return (
    <ol className="host-tips-short">
      {TIPS.map((t, i) => (
        <li key={t.title}>
          <span className="host-tip-number" aria-hidden="true">
            {i + 1}
          </span>
          <div>
            <strong>{t.title}.</strong> {t.short}
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * On a Game's console before it starts, for its Host and Co-hosts: the three things, with what to tap for each. Hidden
 * for that Game on this device once they say Got it.
 */
export function BeforeTheParty({ game, onInvite }: { game: GameView; onInvite?: () => void }) {
  const key = `ee-tips-done-${game.id}`;
  const [done, setDone] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  if (done || game.phase !== "setup" || game.demo) return null;
  const settings = `/games/${game.id}/settings`;
  return (
    <section className="card before-the-party" aria-label="Before the party">
      <h2>Before the party</h2>
      <TipList
        actions={{
          0: game.whenWhere ? (
            <span className="muted">
              ✓ {game.whenWhere} · <Link to={settings}>Change</Link>
            </span>
          ) : (
            <Link to={settings}>⚙ Add When &amp; where</Link>
          ),
          1: onInvite ? (
            <button type="button" className="secondary" onClick={onInvite}>
              🔗 Invite
            </button>
          ) : (
            <CopyInvitation game={game} />
          ),
        }}
      />
      <BigPartyNote />
      {game.later && (
        <>
          <OnTheDay />
          <RemindMe game={game} />
        </>
      )}
      <button
        type="button"
        className="link"
        onClick={() => {
          setDone(true);
          try {
            localStorage.setItem(key, "1");
          } catch {
            // private browsing: it comes back on reload
          }
        }}
      >
        Got it, hide this
      </button>
    </section>
  );
}

/**
 * For 30 or more guests: what the first live game (2026-12-13: 51 Players, 48 Steals, 81 minutes one at a time)
 * taught. Turns at once, helpers beside the Host, and a steady connection. In the create form and Before the party,
 * with the details in the Host's Guide.
 */
export function BigPartyNote() {
  return (
    <div className="big-party" role="note" aria-label="For a big party">
      <strong>Expecting 30 or more?</strong>
      <ul>
        <li>
          <strong>Plan on 2 or 3 turns at once.</strong> A turn takes about a minute and a half, plus Steals: 50 guests one
          at a time is well over an hour. Start with 1 for the first few turns, then raise it in Settings.{" "}
          <Link to="/guide#keeping-it-moving">The math</Link>
        </li>
        <li>
          <strong>Bring helpers.</strong> Someone other than the MC at the keyboard, a spotter watching the room for
          Steals, and one more for each extra turn at once. <Link to="/guide#your-team">Who does what</Link>
        </li>
        <li>
          <strong>Check the internet in the room.</strong> Every Open and Steal is saved online, and a phone hotspot can
          drop. <Link to="/guide#internet">More</Link>
        </li>
      </ul>
    </div>
  );
}

/**
 * For a Game made for later: the day itself has two steps, so a Host doesn't arrive, open the Game, and open
 * check-in and start in the same breath.
 */
export function OnTheDay() {
  return (
    <div className="on-the-day" role="note" aria-label="On the day">
      <strong>On the day, two steps:</strong>
      <ol>
        <li>
          <strong>Open check-in</strong> as people arrive (say, when lunch starts). Everyone who signed up confirms on their
          phone that they brought their gift.
        </li>
        <li>
          <strong>Start game</strong> when the swap begins. Only those checked in are called; anyone who checks in late
          joins the line.
        </li>
      </ol>
    </div>
  );
}

/** Where Create a New Game goes: a signed-in Host's home has the form; anyone else signs in first, with the tips. */
export const HOST_SIGN_IN = "/login?host";
function useCreateLink(): string {
  const api = useApi();
  const [to, setTo] = useState(HOST_SIGN_IN);
  useEffect(() => {
    let current = true;
    api.session().then(
      (s) => current && s && !s.visitor && setTo("/"),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [api]);
  return to;
}

/**
 * "Ready to host your own?": where someone who has watched the tour or run a demo decides to host, with the three
 * things before the party right there (folded away until they're done watching, then open), so they hear them days
 * ahead rather than on the day.
 */
export function HostYourOwn({ tipsOpen = false, demo = false }: { tipsOpen?: boolean; demo?: boolean }) {
  const to = useCreateLink();
  return (
    <section className="card host-your-own" id="host-your-own" aria-label="Host your own">
      <h2>Ready to host your own?</h2>
      <p>
        Hosting is free: sign in with your email (no password, nothing to install) and set up your party's Game.{" "}
        {demo ? null : (
          <>
            Want to press the buttons first? <Link to="/try">Try a demo</Link>.
          </>
        )}
      </p>
      <p>
        <Link to={to} className="button">
          Create a New Game
        </Link>
      </p>
      <details className="host-your-own-tips" open={tipsOpen}>
        <summary>Three tips for before the party</summary>
        <TipList />
        <RemindMe />
      </details>
    </section>
  );
}
