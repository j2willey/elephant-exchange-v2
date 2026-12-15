import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { GameView, Moderation, RosterMode, SharedGame } from "./api.js";
import { useApi } from "./ApiContext.js";
import { useOffSeason } from "./OffSeason.js";
import { GameLook } from "./GameLook.js";
import { useTheme } from "./theme.js";
import { useLiveGame } from "./useLiveGame.js";

/**
 * Everything a Host sets up once rather than taps all evening: posting, the Photos album, the Game's look, and ending
 * the Game. Kept off the Host's console so the console stays the board they run the party from.
 */
export function GameSettings() {
  const { id = "" } = useParams();
  const [game, accept] = useLiveGame(id);
  useTheme(game && game !== "loading" ? game.theme : undefined);
  const back = (
    <Link to={`/games/${id}`} className="back">
      ← Back to the game
    </Link>
  );

  if (game === "loading") return <p className="muted">Loading…</p>;
  if (!game) return <p className="error">There's no Game at this link. Check it with your Host.</p>;
  if (game.role === null) {
    return (
      <div className="stack">
        {back}
        <p className="card muted">Only the Host and Co-hosts can change this Game's settings.</p>
      </div>
    );
  }

  return (
    <div className="stack">
      {back}
      <section className="card">
        <h2>{game.name}: settings</h2>
      </section>
      <GameOptions game={game} onSaved={accept} />
      {!game.demo && game.phase !== "ended" && <PartyKeyword game={game} onSaved={accept} />}
      <Posting game={game} />
      <GameLook game={game} />
      <Cohosts game={game} />
      {game.phase !== "ended" && <EndGame game={game} onEnded={accept} />}
    </div>
  );
}

/**
 * The party keyword: a word guests type on the front page to reach the Game when they can't scan the QR code or type
 * its link (a locked-down work phone). Saved on its own, so the Host hears at once if another party has it.
 */
function PartyKeyword({ game, onSaved }: { game: GameView; onSaved: (game: SharedGame) => void }) {
  const api = useApi();
  const [keyword, setKeyword] = useState(game.keyword);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | string>("idle");
  const site = window.location.host;

  async function save(e: FormEvent) {
    e.preventDefault();
    setStatus("saving");
    const result = await api.setKeyword(game.id, keyword.trim());
    if (!result.ok) return setStatus(result.message.endsWith(".") ? result.message : `${result.message}.`);
    onSaved(result.game);
    setKeyword(result.game.keyword);
    setStatus("saved");
  }

  return (
    <section className="card" aria-label="Party keyword">
      <form className="stack" onSubmit={save}>
        <h2>Party keyword</h2>
        <p className="muted">
          For guests who can't scan the QR code: they go to <strong>{site}</strong>, type this word, and land in your
          Game. They still sign in with their email as usual.
        </p>
        <label htmlFor="opt-keyword">Keyword (optional)</label>
        <input
          id="opt-keyword"
          maxLength={24}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="Saklan"
          aria-describedby="opt-keyword-hint"
          value={keyword}
          onChange={(e) => {
            setKeyword(e.target.value);
            setStatus("idle");
          }}
        />
        <p id="opt-keyword-hint" className="muted hint">
          At least 4 letters or numbers. Guests must type it exactly as you write it here, capitals and all, so show it
          plainly: it's under the QR code on the big screen, and a slide or cards on the tables help. It works until the
          Game ends, then any party may use it.
        </p>
        <button type="submit" className="secondary" disabled={status === "saving" || keyword.trim() === game.keyword}>
          {keyword.trim() === "" && game.keyword ? "Remove keyword" : "Save keyword"}
        </button>
        {status === "saved" ? (
          <p className="muted" role="status">
            {game.keyword ? "Saved." : "Removed."}
          </p>
        ) : status !== "idle" && status !== "saving" ? (
          <p className="error" role="alert">
            {status}
          </p>
        ) : null}
      </form>
    </section>
  );
}

/**
 * The Game's name and rules, as set when it was created, changed here at any time (even mid-Game: a slow party
 * can go to 2 at a time). Only what changed is sent.
 */
function GameOptions({ game, onSaved }: { game: GameView; onSaved: (game: SharedGame) => void }) {
  // Off-season nobody signs in from a phone, so the Host adds every Player (the server keeps it so).
  const offSeason = useOffSeason();
  const api = useApi();
  const [name, setName] = useState(game.name);
  const [tagline, setTagline] = useState(game.tagline);
  const [whenWhere, setWhenWhere] = useState(game.whenWhere);
  const [later, setLater] = useState(game.later);
  // Settled once check-in opens (who must check in is fixed then) or the Game starts.
  const whenFixed = game.checkIn.open || game.phase !== "setup";
  const [slots, setSlots] = useState(String(game.settings.activeSlots));
  const [steals, setSteals] = useState(String(game.settings.maxSteals));
  const [turnSeconds, setTurnSeconds] = useState(String(game.clock.turnSeconds));
  const [rosterMode, setRosterMode] = useState<RosterMode>(game.rosterMode);
  const [approveNames, setApproveNames] = useState(game.approveNames);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | string>("idle");

  async function save(e: FormEvent) {
    e.preventDefault();
    setStatus("saving");
    const rules = {
      ...(Number(slots) !== game.settings.activeSlots ? { activeSlots: Number(slots) } : {}),
      ...(Number(steals) !== game.settings.maxSteals ? { maxSteals: Number(steals) } : {}),
    };
    if (Object.keys(rules).length > 0) {
      const result = await api.command(game.id, { type: "ChangeSettings", settings: rules });
      if (!result.ok) return setStatus(result.message.endsWith(".") ? result.message : `${result.message}.`);
      onSaved(result.game);
    }
    const options = {
      ...(name.trim() !== game.name ? { name: name.trim() } : {}),
      ...(tagline.trim() !== game.tagline ? { tagline: tagline.trim() } : {}),
      ...(whenWhere.trim() !== game.whenWhere ? { whenWhere: whenWhere.trim() } : {}),
      ...(later !== game.later ? { later } : {}),
      ...(Number(turnSeconds) !== game.clock.turnSeconds ? { turnSeconds: Number(turnSeconds) } : {}),
      ...(rosterMode !== game.rosterMode ? { rosterMode } : {}),
      ...(approveNames !== game.approveNames ? { approveNames } : {}),
    };
    if (Object.keys(options).length > 0) {
      const saved = await api.setGameOptions(game.id, options);
      if (!saved) return setStatus("That didn't save. Please try again.");
      onSaved(saved);
    }
    setStatus("saved");
  }

  return (
    <section className="card" aria-label="Game options">
      <form className="stack" onSubmit={save}>
        <h2>Game options</h2>
        <label htmlFor="opt-name">Name of the Game</label>
        <input id="opt-name" required maxLength={100} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        <label htmlFor="opt-tagline">Tagline (optional)</label>
        <input
          id="opt-tagline"
          maxLength={100}
          autoComplete="off"
          placeholder="It's going to be a gas!"
          aria-describedby="opt-tagline-hint"
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
        />
        <p id="opt-tagline-hint" className="muted hint">
          A line under the name on the big screen and everyone's phone.
        </p>
        <label htmlFor="opt-when-where">When &amp; where (optional)</label>
        <input
          id="opt-when-where"
          maxLength={120}
          autoComplete="off"
          placeholder="Fri Dec 12, 10 am · Conference room B"
          aria-describedby="opt-when-where-hint"
          value={whenWhere}
          onChange={(e) => setWhenWhere(e.target.value)}
        />
        <p id="opt-when-where-hint" className="muted hint">
          Shown to guests who open the Game's link before it starts, and in the invitation you copy from 🔗 Invite.
        </p>
        <fieldset className="when-swap" disabled={whenFixed}>
          <legend>When is the swap?</legend>
          <label className="check">
            <input type="radio" name="opt-when-swap" checked={!later} onChange={() => setLater(false)} /> Right now: everyone's here
          </label>
          <label className="check">
            <input type="radio" name="opt-when-swap" checked={later} onChange={() => setLater(true)} /> Later: I'll send the link ahead
          </label>
          <p className="muted hint">
            {whenFixed
              ? "Check-in has opened, so this stays as it is."
              : later
                ? "On the day, press Open check-in as people arrive, so everyone who signed up confirms they brought their gift. Then Start game when the swap begins."
                : whenWhere.trim()
                  ? "Sending the link ahead? Choose Later, so people check in on the day and only those with their gift are called."
                  : "Everyone signs up in the room, and you start when you're ready."}
          </p>
        </fieldset>
        <label htmlFor="opt-slots">Players taking a turn at once</label>
        <input id="opt-slots" type="number" inputMode="numeric" min={1} max={10} required value={slots} onChange={(e) => setSlots(e.target.value)} />
        <label htmlFor="opt-steals">Steals before a Gift is Frozen</label>
        <input id="opt-steals" type="number" inputMode="numeric" min={0} max={20} required value={steals} onChange={(e) => setSteals(e.target.value)} />
        <label htmlFor="opt-seconds">Seconds per turn</label>
        <input
          id="opt-seconds"
          type="number"
          inputMode="numeric"
          min={0}
          max={600}
          required
          aria-describedby="opt-seconds-hint"
          value={turnSeconds}
          onChange={(e) => setTurnSeconds(e.target.value)}
        />
        <p id="opt-seconds-hint" className="muted hint">
          A countdown to keep things moving. Nobody is skipped when it runs out. 0 for none.
        </p>
        {!offSeason && (
          <fieldset className="choices">
            <legend>Who adds the Players?</legend>
            <label>
              <input type="radio" name="opt-roster" checked={rosterMode === "host"} onChange={() => setRosterMode("host")} />
              I'll enter them, or let them in from a waiting room
            </label>
            <label>
              <input type="radio" name="opt-roster" checked={rosterMode === "self"} onChange={() => setRosterMode("self")} />
              Players sign up on their phones and go straight in
            </label>
          </fieldset>
        )}
        <label className="check">
          <input type="checkbox" aria-describedby="opt-approve-hint" checked={approveNames} onChange={(e) => setApproveNames(e.target.checked)} /> Approve
          names before everyone sees them
        </label>
        <p id="opt-approve-hint" className="muted hint">
          For a tough crowd. A name someone picks for themselves shows as "New player" or "Guest" until you or a Co-host
          approves it. You can rename anyone, and lock the name, either way.
        </p>
        {status !== "idle" && status !== "saving" && (
          <p className={status === "saved" ? "muted" : "error"} role={status === "saved" ? "status" : "alert"}>
            {status === "saved" ? "Saved." : status}
          </p>
        )}
        <button type="submit" disabled={status === "saving"}>
          Save options
        </button>
      </form>
    </section>
  );
}

const modes: { mode: Moderation; label: string }[] = [
  { mode: "open", label: "Open: Posts appear at once" },
  { mode: "approval", label: "Approval: each Post waits for you to approve it" },
  { mode: "paused", label: "Paused: nobody can post" },
];

function Posting({ game }: { game: GameView }) {
  const api = useApi();
  return (
    <section className="card" aria-label="Chat settings">
      <h2>Chat</h2>
      <fieldset className="choices">
        <legend>Posting</legend>
        {modes.map(({ mode, label }) => (
          <label key={mode}>
            <input type="radio" name="moderation" checked={game.moderation === mode} onChange={() => void api.setModeration(game.id, mode)} />
            {label}
          </label>
        ))}
      </fieldset>
      <FeedLimits game={game} />
      <p className="album">
        <a href={`/api/games/${encodeURIComponent(game.id)}/album.zip`} download>
          Download all the Photos
        </a>{" "}
        <span className="muted hint">(a .zip). Photos are deleted 60 days after the Game's last move, so keep a copy.</span>
      </p>
    </section>
  );
}

/**
 * Against flooding the Feed: how many Posts a guest may make in a minute, and how often a holder may send their
 * Gift's pitch to the top of the Feed again. The Host and Co-hosts are never held back.
 */
function FeedLimits({ game }: { game: GameView }) {
  const api = useApi();
  const [perMinute, setPerMinute] = useState(String(game.postsPerMinute));
  const [repitch, setRepitch] = useState(String(game.repitchMinutes));
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");

  async function save(e: FormEvent) {
    e.preventDefault();
    setStatus("saving");
    const saved = await api.setGameOptions(game.id, { postsPerMinute: Number(perMinute), repitchMinutes: Number(repitch) });
    setStatus(saved ? "saved" : "failed");
  }

  return (
    <form className="stack feed-limits" aria-label="Chat limits" onSubmit={save}>
      <label htmlFor="posts-per-minute">Most Posts a guest can make in a minute</label>
      <input
        id="posts-per-minute"
        type="number"
        inputMode="numeric"
        min={0}
        max={60}
        required
        aria-describedby="posts-per-minute-hint"
        value={perMinute}
        onChange={(e) => (setPerMinute(e.target.value), setStatus("idle"))}
      />
      <p id="posts-per-minute-hint" className="muted hint">
        A few quick replies are fine; this stops anyone flooding the Chat. You and your Co-hosts aren't limited. 0 for no
        limit.
      </p>
      <label htmlFor="repitch-minutes">Minutes before a holder can pitch their Gift again</label>
      <input
        id="repitch-minutes"
        type="number"
        inputMode="numeric"
        min={0}
        max={120}
        required
        aria-describedby="repitch-minutes-hint"
        value={repitch}
        onChange={(e) => (setRepitch(e.target.value), setStatus("idle"))}
      />
      <p id="repitch-minutes-hint" className="muted hint">
        "Pitch it again" sends a holder's pitch back to the top of the Chat. This keeps the same ad from bombarding
        everyone. 0 for no wait.
      </p>
      <button type="submit" className="secondary" disabled={status === "saving"}>
        Save Chat limits
      </button>
      {status === "saved" && (
        <p className="muted" role="status">
          Saved.
        </p>
      )}
      {status === "failed" && (
        <p className="error" role="alert">
          That didn't save. Please try again.
        </p>
      )}
    </form>
  );
}

/**
 * Co-hosts can do everything the Host can at the party (run turns, the vote, the big screen, settings), except
 * appoint Co-hosts or delete the Game. The Host adds them by email; nothing is sent: they sign in with that email
 * and find the Game on their home screen.
 */
function Cohosts({ game }: { game: GameView }) {
  const api = useApi();
  const [list, setList] = useState<string[] | null>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const isHost = game.role === "host";

  useEffect(() => {
    let current = true;
    api.cohosts(game.id).then(
      (l) => current && setList(l),
      () => current && setList([]),
    );
    return () => {
      current = false;
    };
  }, [api, game.id]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.addCohost(game.id, email.trim());
      setList(await api.cohosts(game.id));
      setEmail("");
    } catch {
      setError("That didn't work. Check the email and try again.");
    }
  }

  async function remove(who: string) {
    setError(null);
    try {
      await api.removeCohost(game.id, who);
      setList(await api.cohosts(game.id));
    } catch {
      setError("That didn't work. Please try again.");
    }
  }

  return (
    <section className="card stack" aria-label="Co-hosts">
      <h2>Co-hosts</h2>
      <p className="muted hint">
        Someone to run the party with you, or instead of you if you'd like to play. A Co-host can do everything at the
        party that you can, but can't add Co-hosts or delete the Game.
      </p>
      {isHost && <Link to={`/games/${game.id}/cohosts`}>🛡 Find someone in the Game to make a Co-host</Link>}
      {list === null ? (
        <p className="muted">Loading…</p>
      ) : list.length === 0 ? (
        <p className="muted">None yet.</p>
      ) : (
        <ul className="cohost-list" aria-label="Co-hosts of this Game">
          {list.map((who) => (
            <li key={who}>
              <span>{who}</span>
              {isHost && (
                <button type="button" className="link danger" aria-label={`Remove ${who}`} onClick={() => void remove(who)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {isHost && (
        <form className="stack" onSubmit={add}>
          <label htmlFor="cohost-email">Add a Co-host by email</label>
          <div className="inline">
            <input
              id="cohost-email"
              type="email"
              required
              autoComplete="off"
              aria-describedby="cohost-hint"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button type="submit" className="secondary">
              Add
            </button>
          </div>
          <p id="cohost-hint" className="muted hint">
            No email is sent. Tell them to sign in at {window.location.host} with this address; the Game will be on their
            home screen.
          </p>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** The Host may end the Game at any moment (the room booking may run out), but never by one stray tap. */
export function EndGame({ game, onEnded, label = "End the Game" }: { game: GameView; onEnded: (game: SharedGame) => void; label?: string }) {
  const api = useApi();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function end() {
    const result = await api.command(game.id, { type: "EndGame" });
    if (result.ok) {
      onEnded(result.game);
      navigate(`/games/${game.id}`); // where the Worst Gift Vote is
    } else {
      setError(result.message);
    }
  }

  return (
    <section className="card">
      {!asking ? (
        <button className="link danger" onClick={() => setAsking(true)}>
          {label}
        </button>
      ) : (
        <>
          <p>End the Game now? Everyone keeps the Gift they're holding, and nobody else gets a turn.</p>
          <div className="inline">
            <button className="danger-solid" onClick={() => void end()}>
              Yes, end it now
            </button>
            <button className="secondary" onClick={() => setAsking(false)}>
              Keep playing
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
