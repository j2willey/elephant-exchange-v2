/**
 * The welcome a guest gets on a Game's link (the QR code, the Invite link, a forwarded invitation): who they are,
 * then whether they're playing or watching, or just watch. Who someone is in a Game is their email, proved by the
 * emailed link (ADR 0007), so posting and playing wait for it; watching needs nothing.
 *
 * Playing is asked only once they're signed in, and only by ticking "I brought a gift" themselves, on its own,
 * right before the button: people click through forms, and a Player without a gift leaves someone without one
 * (Jim, 2026-12-09).
 */
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import type { AskingToPlay, GameView, SharedGame, Viewer } from "./api.js";
import { useApi } from "./ApiContext.js";
import { RenameButton } from "./Rename.js";
import { ThemeLogo } from "./theme.js";
import { useOffSeason, WatchOnlyNote } from "./OffSeason.js";

type Accept = (game: SharedGame | null, viewer?: Partial<Viewer>) => void;

/** What the emailed link carries back: their Name. Playing or watching is asked once they're back. */
export const welcomeReturn = (gameId: string, name: string) => {
  const path = `/games/${encodeURIComponent(gameId)}?as=choose`;
  const withName = `${path}&name=${encodeURIComponent(name)}`;
  return withName.length <= 200 ? withName : path; // the server refuses longer; they'd be asked their Name again
};

/** "Just watch", remembered for this Game on this phone so the welcome doesn't come back on every visit. */
export function useWatching(gameId: string): [boolean, () => void] {
  const key = `ee-watching-${gameId}`;
  const [watching, setWatching] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  return [
    watching,
    () => {
      setWatching(true);
      try {
        localStorage.setItem(key, "1");
      } catch {
        // private browsing: the welcome comes back on reload, which is fine
      }
    },
  ];
}

/** Whether this person has said who they are in the Game yet: a Player, or a Guest with a Name. */
export const knownIn = (game: GameView) => Boolean(game.me || game.myName?.name || game.myName?.pending);

/** The When & where line, if the Host wrote one. */
export function WhenWhere({ game }: { game: GameView }) {
  return game.whenWhere ? <p className="when-where">📍 {game.whenWhere}</p> : null;
}

/** The whole first screen: the Game, the form, and Just watch. */
export function Welcome({ game, signedIn, accept, onWatch }: { game: GameView; signedIn: boolean; accept: Accept; onWatch: () => void }) {
  return (
    <div className="guest welcome stack">
      {/* Which party this is, before anything else: someone may scan a phone still showing another party's Game. */}
      <header className="guest-head">
        <p className="eyebrow joining">You're joining</p>
        <ThemeLogo theme={game.theme} />
        <h2>{game.name}</h2>
        {game.tagline && <p className="game-tagline">{game.tagline}</p>}
        <WhenWhere game={game} />
      </header>
      <p className="card welcome-intro">
        Welcome! Follow along with the gift swap here: who's up, every Gift that's opened, and the 💬 Chat.
      </p>
      <WelcomeForm game={game} signedIn={signedIn} accept={accept} onWatch={onWatch} />
      {!signedIn && (
      <section className="card stack" aria-label="Just watch">
        <button type="button" className="secondary" onClick={onWatch}>
          Just watch (not in the swap)
        </button>
        <p className="muted hint">
          No email needed to watch, but watchers aren't called for a turn. Brought a gift? Join in above. You can also join
          from the 👥 Players tab any time.
        </p>
      </section>
      )}
    </div>
  );
}

/**
 * Signed out: their Name and email, for the sign-in link, which comes back to the Game. Signed in (back from the
 * link, or already): their Name, and playing or watching (PlayOrWatch).
 */
export function WelcomeForm({ game, signedIn, accept, onWatch }: { game: GameView; signedIn: boolean; accept: Accept; onWatch?: () => void }) {
  const offSeason = useOffSeason();
  if (signedIn) return <PlayOrWatch game={game} accept={accept} />;
  // Off-season nothing is emailed, so a guest can only watch (OffSeason.tsx).
  if (offSeason) return <WatchOnlyNote onWatch={onWatch} />;
  return <SignInToJoin game={game} onWatch={onWatch} />;
}

function SignInToJoin({ game, onWatch }: { game: GameView; onWatch?: (() => void) | undefined }) {
  const api = useApi();
  const ids = useId();
  const [name, setName] = useState(() => api.guestName());
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setError(null);
    setStatus("sending");
    const sent = await api.requestLink(email, welcomeReturn(game.id, trimmed)).catch(() => "failed" as const);
    if (sent === "sent") {
      api.setGuestName(trimmed);
      setStatus("sent");
      return;
    }
    setStatus("idle");
    setError(
      sent === "tooMany"
        ? "Too many sign-in links have been asked for. Please wait a few minutes and try again."
        : sent === "invalidEmail"
          ? "That doesn't look like an email address."
          : "Something went wrong sending the link. Please try again.",
    );
  }

  if (status === "sent") {
    return (
      <section className="card" aria-live="polite" aria-label="Check your email">
        <h2>Check your email</h2>
        <p>
          We sent a link to <strong>{email.trim()}</strong>. Tap it to come back to <strong>{game.name}</strong> as{" "}
          <strong>{name.trim()}</strong>, then say whether you're playing or watching.
        </p>
        <p className="muted">
          Not there in a minute or two? Check your <strong>spam or junk folder</strong> for an email from Elephant
          Exchange.
        </p>
        <div className="inline">
          {onWatch && (
            <button type="button" onClick={onWatch}>
              Watch while you wait
            </button>
          )}
          <button type="button" className="secondary" onClick={() => setStatus("idle")}>
            Wrong address, or send it again
          </button>
        </div>
      </section>
    );
  }

  return (
    <form className="card stack" onSubmit={submit} aria-label="Join this Game">
      <h2>Join in</h2>
      <label htmlFor={`${ids}-name`}>Your name, as everyone will see it</label>
      <input
        id={`${ids}-name`}
        autoComplete="given-name"
        autoCapitalize="words"
        maxLength={100}
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <label htmlFor={`${ids}-email`}>Email address</label>
      <input
        id={`${ids}-email`}
        type="email"
        autoComplete="email"
        inputMode="email"
        required
        aria-describedby={`${ids}-why-email`}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      {/* Almost nobody filled this in: say why it's asked, right where it's asked (Jim, 2026-12-05). */}
      <p id={`${ids}-why-email`} className="muted hint why-email">
        Your email is just your ID for this Game: we send one link so we know it's you. No password, no account, no
        newsletters, and it isn't used beyond the Game.
        {onWatch ? " Only watching? No email needed: Just watch is below." : ""}
      </p>
      <p className="muted hint">Back from the link, you'll say whether you're 🎁 playing or 👓 watching.</p>
      {game.rosterMode !== "self" && (
        <p className="muted hint">On the Host's guest list already? Use the email they have for you, and you're in as yourself.</p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={!name.trim() || status === "sending"}>
        Email me a link to join
      </button>
      <p className="muted hint">Hosting this Game? Sign in here too, to run it from this device.</p>
    </form>
  );
}

/** What ticking "I brought a gift" says, in this Game: there now, planned (signing up ahead), or asking the Host. */
function giftWords(game: GameView): { box: string; hint: string } {
  const started = game.phase !== "setup";
  const ahead = game.later && !game.checkIn.open && !started;
  if (game.rosterMode !== "self")
    return { box: "Yes, I brought a wrapped gift for the swap", hint: "You'll wait in the waiting room until the Host lets you in as a Player. Meanwhile you can chat and post photos." };
  if (ahead)
    return {
      box: "Yes, I'm bringing a wrapped gift for the swap",
      hint: "You'll be on the Players list. On the day, you'll confirm on your phone that you have it with you.",
    };
  return {
    box: "Yes, I brought a wrapped gift, and it's here for the swap",
    hint: started ? "You'll join the Players not called yet." : "You'll be on the Players list, waiting for the Host to start.",
  };
}

/**
 * The box a would-be Player ticks themselves, on its own and right before the button: they brought a gift. Kindly
 * worded, since forgetting happens, and saying watching is just as welcome.
 */
export function GiftPromise({ game, checked, onChange }: { game: GameView; checked: boolean; onChange: (checked: boolean) => void }) {
  const { box, hint } = giftWords(game);
  return (
    <div className="gift-promise stack">
      <p className="gift-promise-why">
        Each Player puts one wrapped gift on the pile, so there's a gift for everyone. No gift today? No problem:
        watching is fun too, and you can still chat and vote.
      </p>
      <label className="check gift-promise-box">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>🎁 {box}</span>
      </label>
      <p className="muted hint">{hint}</p>
    </div>
  );
}

/**
 * Signed in and new to the Game: their Name, then 🎁 playing or 👓 watching, picked on purpose (nothing is picked to
 * start with). Playing needs the gift box ticked before its button works.
 */
export function PlayOrWatch({ game, accept }: { game: GameView; accept: Accept }) {
  const api = useApi();
  const ids = useId();
  const [name, setName] = useState(() => api.guestName());
  const [as, setAs] = useState<"player" | "guest" | null>(null);
  const [gift, setGift] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selfSignUp = game.rosterMode === "self";
  const ready = name.trim() !== "" && (as === "guest" || (as === "player" && gift));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || !as) return;
    setError(null);
    setBusy(true);
    const failed = await finishJoining(api, game, as, name.trim(), accept);
    setBusy(false);
    if (failed) setError(failed);
  }

  return (
    <form className="card stack play-or-watch" onSubmit={submit} aria-label="Playing or watching?">
      <h2>You're joining {game.name}</h2>
      <label htmlFor={`${ids}-name`}>Your name, as everyone will see it</label>
      <input
        id={`${ids}-name`}
        autoComplete="given-name"
        autoCapitalize="words"
        maxLength={100}
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <fieldset className="choices">
        <legend>Are you playing in the swap, or just watching?</legend>
        <label className={`choice${as === "player" ? " picked" : ""}`}>
          <input type="radio" name={`${ids}-as`} checked={as === "player"} onChange={() => setAs("player")} />
          <span className="choice-icon" aria-hidden="true">
            🎁
          </span>
          <span>
            <strong>Playing</strong>
            <br />
            <span className="muted">I brought a gift, and my name gets called for a turn</span>
          </span>
        </label>
        <label className={`choice${as === "guest" ? " picked" : ""}`}>
          <input
            type="radio"
            name={`${ids}-as`}
            checked={as === "guest"}
            onChange={() => {
              setAs("guest");
              setGift(false);
            }}
          />
          <span className="choice-icon" aria-hidden="true">
            👓
          </span>
          <span>
            <strong>Just watching</strong>
            <br />
            <span className="muted">Not in the swap: my name won't be called</span>
          </span>
        </label>
      </fieldset>
      {as === "player" && <GiftPromise game={game} checked={gift} onChange={setGift} />}
      {/* At the first live game a Player picked Watching to watch the big screen instead of his phone, and was never
          called (Jim, 2026-12-14). Said plainly, right before the button. */}
      {as === "guest" && (
        <p className="watch-only-note" role="note">
          <strong>Watchers aren't in the gift swap.</strong> Your name won't be called and you won't take a gift home.
          Brought a gift, but would rather watch the big screen than your phone? Pick <strong>🎁 Playing</strong>: your
          phone is optional once you're in.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={!ready || busy}>
        {as === "guest" ? "👓 Join as a guest, just watching" : selfSignUp ? "🎁 Join as a Player" : "🎁 Ask the Host to add me"}
      </button>
    </form>
  );
}

/**
 * Joins as a Player (in a Host-entered Game: asks the Host to add them) or sets a Guest's Name; says what went
 * wrong, if anything.
 */
async function finishJoining(api: ReturnType<typeof useApi>, game: GameView, as: "player" | "guest", name: string, accept: Accept): Promise<string | null> {
  const gameId = game.id;
  if (as === "player" && game.rosterMode !== "self") {
    const asked = await api.askToPlay(gameId, name);
    if (!asked.ok) return asked.message;
    api.setGuestName(name);
    const now = await api.game(gameId);
    if (now) accept(null, { myName: now.myName, asking: now.asking, me: now.me });
    return null;
  }
  if (as === "player") {
    const result = await api.join(gameId, name);
    if (!result.ok) return result.message.endsWith(".") ? result.message : `${result.message}.`;
    api.setGuestName(name);
    // Under Approve names they play as "New player" until it's approved; their phone says so.
    const shown = result.game.players.find((p) => p.id === result.me.playerId)?.name ?? null;
    accept(result.game, { me: result.me, myName: { name: shown, locked: false, pending: shown === name ? null : name } });
    return null;
  }
  const changed = await api.changeMyName(gameId, name);
  if (changed === "failed") return "That didn't work. Please try again.";
  if (typeof changed === "object") return changed.taken;
  if (changed === "locked") return "Your Host set your name.";
  api.setGuestName(name);
  accept(null, { myName: changed === "ok" ? { name, locked: false, pending: null } : { name: null, locked: false, pending: name } });
  return null;
}

/**
 * Back from the emailed link, signed in: `?as=…&name=…` carries the Name they gave on the welcome screen, which
 * fills in PlayOrWatch. Nobody is made a Player here, not even by an older link that said `as=player`: they say so
 * themselves, now they're back. Done once, then the address is tidied. True while that's under way, so the
 * welcome screen doesn't flash up in the meantime.
 */
export function useWelcomeReturn(game: GameView | null | "loading", signedIn: boolean | "loading"): boolean {
  const api = useApi();
  const { search, pathname } = useLocation();
  const navigate = useNavigate();
  const done = useRef(false);
  const [finishing, setFinishing] = useState(() => new URLSearchParams(search).has("as"));
  useEffect(() => {
    if (done.current || game === "loading" || signedIn === "loading") return;
    const params = new URLSearchParams(search);
    if (!game || signedIn !== true || !params.has("as")) return setFinishing(false);
    done.current = true;
    const name = params.get("name")?.trim();
    navigate(pathname, { replace: true });
    if (name && game.role === null && !knownIn(game)) api.setGuestName(name);
    setFinishing(false);
  }, [game, signedIn, search, pathname, navigate, api]);
  return finishing;
}

/**
 * The invitation a Host pastes into their own email or team chat: the Game, When & where and its link. Sent from the
 * Host's own address, it reaches people far better than an email from the app would (docs/invite-plan.md).
 */
export function invitationText(game: Pick<GameView, "id" | "name" | "tagline" | "whenWhere" | "rosterMode"> & { keyword?: string }, origin: string): string {
  const lines = [`You're invited: ${game.name}`];
  if (game.tagline) lines.push(game.tagline);
  if (game.whenWhere) lines.push(game.whenWhere);
  lines.push(
    "",
    "Bring a wrapped gift for the White Elephant swap.",
    game.rosterMode === "self"
      ? "You can sign up as a Player ahead of time at the link below. On the day, it's there to follow along on your phone if you like: every gift, who's up next, and the chat."
      : "On the day, follow along on your phone if you like: every gift, who's up next, and the chat.",
    `${origin}/games/${game.id}`,
  );
  if (game.keyword) lines.push(`Link won't open? Go to ${origin.replace(/^https?:\/\//, "")} and type the party keyword: ${game.keyword}`);
  return lines.join("\n");
}

/** "Copy invitation": the invitation text on the clipboard. */
export function CopyInvitation({ game, className = "secondary" }: { game: GameView; className?: string }) {
  const [copied, setCopied] = useState(false);
  if (typeof navigator === "undefined" || !navigator.clipboard) return null;
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        void navigator.clipboard.writeText(invitationText(game, window.location.origin)).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? "Copied!" : "Copy invitation"}
    </button>
  );
}

/**
 * On the Players tab of a Guest in a Host-entered Game: ask the Host to add them as a Player (they brought a gift), or,
 * once asked, that they're waiting, with a way to take it back. Their phone hears the Host's answer by itself.
 */
export function AskToPlay({ game, accept }: { game: GameView; accept: Accept }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [gift, setGift] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = game.myName?.name ?? game.myName?.pending ?? api.guestName();
  if (game.phase === "ended") return <p className="card muted">You followed along as a guest.</p>;

  async function change(ask: boolean) {
    setBusy(true);
    const done = ask ? await api.askToPlay(game.id, name) : { ok: await api.stopAsking(game.id), message: "That didn't work. Please try again." };
    setBusy(false);
    // Someone else here goes by their name: they change it (on this tab) and ask again.
    setError(done.ok ? null : done.message);
    if (done.ok) accept(null, { asking: ask });
  }

  return (
    <section className="card stack" aria-label="Playing?">
      {game.asking ? (
        <>
          <p>
            <strong>You're in the waiting room.</strong> You've asked to play, and the Host will let you in as a Player
            soon. This page updates by itself. Meanwhile you can chat and post photos.
          </p>
          <button type="button" className="link" disabled={busy} onClick={() => void change(false)}>
            Take it back
          </button>
        </>
      ) : (
        <>
          <p>You're following along as a guest. The Host lets the Players in for this Game.</p>
          {name && (
            <>
              <GiftPromise game={game} checked={gift} onChange={setGift} />
              <button type="button" className="secondary" disabled={busy || !gift} onClick={() => void change(true)}>
                🎁 Ask the Host to add me
              </button>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

/** For the Host and Co-hosts: who's in the waiting room (asking to be added as a Player), kept current. */
export function useAskingToPlay(game: GameView | null | "loading", changes: number): { asking: AskingToPlay[]; reload: () => void } {
  const api = useApi();
  const [asking, setAsking] = useState<AskingToPlay[]>([]);
  const [answered, setAnswered] = useState(0);
  const ready = game !== null && game !== "loading";
  const id = ready ? game.id : "";
  const runs = ready && game.role !== null && game.rosterMode !== "self";

  useEffect(() => {
    if (!runs) return setAsking([]);
    let current = true;
    api.askingToPlay(id).then(
      (list) => current && setAsking(list),
      () => {}, // keep what we had
    );
    return () => {
      current = false;
    };
  }, [api, id, runs, changes, answered]);

  return { asking, reload: () => setAnswered((n) => n + 1) };
}

/**
 * For the Host and Co-hosts: the waiting room. Guests who say they brought a gift wait here until the Host or a
 * Co-host lets them in, each with a tap or everyone at once, or says they're not playing.
 */
export function AskingToPlayPanel({ game, asking, reload }: { game: GameView; asking: AskingToPlay[]; reload: () => void }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (asking.length === 0) return null;
  const answer = (key: string, add: boolean) =>
    void api.answerAsk(game.id, key, add).then((done) => {
      setNote(done.ok ? null : done.message);
      reload();
    });
  const everyone = async () => {
    setBusy(true);
    const done = await api.letEveryoneIn(game.id);
    setBusy(false);
    // Anyone whose name someone else goes by stays, marked, to rename and let in.
    setNote(done && done.stayed.length > 0 ? `Still waiting, to tell apart from someone with the same name: ${done.stayed.join(", ")}. Rename them (add an initial), then let them in.` : null);
    reload();
  };
  return (
    <section className="card names-waiting" aria-label="Waiting room">
      <div className="waiting-head">
        <h2>Waiting room ({asking.length})</h2>
        {asking.length > 1 && (
          <button type="button" disabled={busy} onClick={() => void everyone()}>
            Let everyone in
          </button>
        )}
      </div>
      <p className="muted hint">They say they brought a gift. Not sure about someone? Ask them before you let them in.</p>
      {note && (
        <p className="error" role="alert">
          {note}
        </p>
      )}
      <ul className="people">
        {asking.map((a) => (
          <li key={a.key} aria-label={a.name}>
            <span className="person">
              <strong>{a.name}</strong>
              {a.clash && <span className="muted hint"> · Needs an initial: {a.clash}</span>}
            </span>
            <span className="inline">
              <RenameButton gameId={game.id} who={{ key: a.key }} name={a.name} label="✏️ Rename" onDone={reload} />
              <button type="button" disabled={busy || a.clash !== null} onClick={() => answer(a.key, true)}>
                Let in
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => answer(a.key, false)}>
                Not playing
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
