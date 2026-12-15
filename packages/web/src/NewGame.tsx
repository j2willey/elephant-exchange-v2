import { RECOMMENDED_OPTIONS, type GameOptions } from "@elephant/rules";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { BUSY_MESSAGE, ServerBusy, type MyOrg, type NewGameRequest, type Session } from "./api.js";
import { OverflowLink } from "./OverflowLink.js";
import { BigPartyNote } from "./HostTips.js";
import { useApi } from "./ApiContext.js";
import { useOffSeason } from "./OffSeason.js";
import { fromDraft, GameOptionFields, optionsInWords, toDraft, type OptionDraft } from "./GameOptionFields.js";

const same = (a: GameOptions, b: GameOptions) => (Object.keys(a) as (keyof GameOptions)[]).every((k) => a[k] === b[k]);

/** A small group: the usual rules, the Host types in the names, no turn timer. Offered, not promoted (big rooms first). */
export const SMALL_GROUP_OPTIONS: Readonly<GameOptions> = Object.freeze({ ...RECOMMENDED_OPTIONS, rosterMode: "host", turnSeconds: 0 });

/**
 * Creating a Game. A first-time Host picks "Use recommended settings" or "Customize settings"; the full list explains
 * every option, and "Always start with these settings" saves them to their account, so next time one tap creates the
 * Game with them. Whatever is chosen can be changed later in the Game's Settings.
 */
export function NewGame({
  session,
  onOptionsSaved,
  smallGroup = false,
}: {
  session: Session;
  onOptionsSaved: (options: GameOptions | null, always: boolean) => void;
  /** From an older "?small" link: the form opens with the small-group settings. */
  smallGroup?: boolean;
}) {
  const api = useApi();
  const navigate = useNavigate();
  // Off-season nobody signs in from a phone, so the Host adds every Player (the server makes it so too).
  const offSeason = useOffSeason();
  const [open, setOpen] = useState(smallGroup);
  // A small group in one room: right now, the Host types in the names, no turn timer (SMALL_GROUP_OPTIONS).
  const [small, setSmall] = useState(smallGroup);
  const [name, setName] = useState("Gift exchange");
  // When the swap is: right now (everyone is here), or later, with the link sent ahead and check-in on the day.
  const [later, setLater] = useState(false);
  // Whether people add themselves as Players from their phones (scanning the QR code) or the Host adds each one.
  const [selfSignUp, setSelfSignUp] = useState(() => (session.alwaysMyOptions && session.myOptions ? session.myOptions.rosterMode : RECOMMENDED_OPTIONS.rosterMode) === "self");
  const [orgs, setOrgs] = useState<MyOrg[]>([]);
  const [orgId, setOrgId] = useState("");
  const [customizing, setCustomizing] = useState(false);
  const saved = session.myOptions;
  const [draft, setDraft] = useState<OptionDraft>(toDraft(saved ?? RECOMMENDED_OPTIONS));
  const [always, setAlways] = useState(session.alwaysMyOptions);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [overflow, setOverflow] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    let current = true;
    api.myOrgs().then((mine) => current && setOrgs(mine));
    return () => {
      current = false;
    };
  }, [api, open]);

  if (!open)
    return (
      <>
        {/* The same two buttons, in the same order and colors, as the front page's; signed in, the ▶ is on this one. */}
        <button onClick={() => setOpen(true)}>
          <span aria-hidden="true">▶ </span>Create a New Game
        </button>
      </>
    );

  async function create(request: Omit<NewGameRequest, "name" | "orgId">) {
    setBusy(true);
    setFailed(null);
    // On the quick paths, the sign-up box decides who adds the Players; changing it makes the settings their own.
    // A small group's Host types in the names (SMALL_GROUP_OPTIONS), whatever their saved settings say.
    if (!customizing && !small) {
      const rosterMode = selfSignUp ? "self" : "host";
      if (rosterMode !== request.options.rosterMode) request = { ...request, options: { ...request.options, rosterMode }, start: "customized" };
    }
    try {
      const id = await api.createGame({ name: name.trim(), orgId: orgId || undefined, later, ...request });
      if (request.remember === true) onOptionsSaved(request.options, true);
      if (request.remember === false) onOptionsSaved(saved, false);
      navigate(`/games/${id}`);
    } catch (e) {
      setFailed(e instanceof ServerBusy ? BUSY_MESSAGE : "The Game couldn't be created. Please try again.");
      setOverflow(e instanceof ServerBusy ? e.overflowUrl : undefined);
      setBusy(false);
    }
  }

  function submitCustom(e: FormEvent) {
    e.preventDefault();
    const options = fromDraft(draft);
    // Opened the list but changed nothing: still the recommended (or their saved) settings, for the statistics.
    const start = same(options, RECOMMENDED_OPTIONS) ? "recommended" : saved && session.alwaysMyOptions && same(options, saved) ? "saved" : "customized";
    void create({ options, start, looked: true, remember: always });
  }

  const usesSaved = session.alwaysMyOptions && saved !== null;

  /** Opens the full list, carrying over the sign-up box's choice. */
  function customize() {
    setDraft((d) => ({ ...d, rosterMode: selfSignUp ? "self" : "host" }));
    setCustomizing(true);
  }

  return (
    <form className="card stack new-game" onSubmit={customizing ? submitCustom : (e) => e.preventDefault()}>
      <h2>New Game</h2>
      <p className="playbook-nudge">
        📖 New to hosting, or want a refresher? The <Link to="/guide">Host's Guide</Link> explains how the game
        works and how to run a smooth party.
      </p>
      <p className="muted hint new-game-crowd">
        Choose the settings for your crowd: a relaxed group may enjoy 3 or 4 Steals per gift and lots of back-and-forth,
        while 1 or 2 keeps it short when everyone needs to get back to work. Once it's created, you'll see the{" "}
        <Link to="/guide#before-the-party">three tips for before the party</Link>.
      </p>
      <BigPartyNote />
      <label htmlFor="game-name">Name of the Game</label>
      <input id="game-name" required maxLength={100} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      {orgs.length > 0 && (
        <>
          <label htmlFor="new-game-org">Organization</label>
          <select id="new-game-org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            <option value="">None (the app's own look)</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </>
      )}

      <fieldset className="when-swap">
        <legend>When is the swap?</legend>
        <label className="check">
          <input type="radio" name="when-swap" checked={!later} onChange={() => setLater(false)} /> Right now: everyone's here
        </label>
        <label className="check">
          <input type="radio" name="when-swap" checked={later} onChange={() => setLater(true)} /> Later: I'll send the link ahead
        </label>
        {!later && !small && (
          <p className="muted hint later-nudge">
            Is the party on another day? Choose <strong>Later</strong>: guests can sign up ahead, and check-in on the day
            tells who brought a gift (they play) from who didn't (they watch).
          </p>
        )}
        {later && (
          <p className="muted hint">
            On the day there are two steps. As people arrive, press <strong>Open check-in</strong>: everyone who signed up
            confirms on their phone that they brought their gift. Then press <strong>Start game</strong> when the swap begins.
            Only those checked in are called.
          </p>
        )}
      </fieldset>

      {!customizing && small && (
        <>
          <p className="muted hint small-group">
            Simpler settings for a small group: you type in each name, one player takes a turn at a time, 3 Steals
            before a gift is Frozen, and no turn timer.
          </p>
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={() => void create({ options: { ...SMALL_GROUP_OPTIONS }, start: "customized" })}
          >
            Create the Game
          </button>
          <button type="button" className="link" onClick={() => setSmall(false)}>
            Not a small group? Back to the usual choices
          </button>
        </>
      )}

      {!customizing && !small && !offSeason && (
        <div className="sign-up-choice">
          <label className="check">
            <input type="checkbox" checked={selfSignUp} onChange={(e) => setSelfSignUp(e.target.checked)} /> Let people sign themselves up
            on their phones
          </label>
          <p className="muted hint">
            {selfSignUp
              ? "They scan the QR code or open the link, and say whether they brought a gift. You can still add anyone without a phone."
              : later
                ? "You'll add each Player yourself, or paste in a guest list; anyone else who opens the link asks you to add them."
                : "Tip: for a party where people arrive and scan the QR code, tick this so they add themselves while you mingle. Otherwise you add each Player yourself."}
          </p>
        </div>
      )}

      {!customizing && !small && usesSaved && (
        <>
          <p className="muted hint">Your settings: {optionsInWords(saved)}</p>
          <button type="button" disabled={busy || !name.trim()} onClick={() => void create({ options: saved, start: "saved" })}>
            Create the Game
          </button>
          <button type="button" className="link" onClick={customize}>
            Change my settings
          </button>
        </>
      )}

      {!customizing && !small && !usesSaved && (
        <>
          <div className="inline start-choices">
            <button type="button" disabled={busy || !name.trim()} onClick={() => void create({ options: { ...RECOMMENDED_OPTIONS }, start: "recommended" })}>
              Use recommended settings
            </button>
            <button type="button" className="secondary" onClick={customize}>
              Customize settings
            </button>
          </div>
          <p className="muted hint">You can change any setting later, in the Game's Settings.</p>
        </>
      )}

      {!customizing && !small && (
        <button
          type="button"
          className="link small-group-link"
          onClick={() => {
            setSmall(true);
            setLater(false);
            setSelfSignUp(false);
          }}
        >
          Small group? Simpler settings
        </button>
      )}

      {customizing && (
        <>
          <p className="muted hint">
            The recommended settings suit most parties. Tap ⓘ to see what each one is for. You can change any of them later,
            in the Game's Settings.
          </p>
          <GameOptionFields value={draft} onChange={setDraft} />
          <button type="button" className="link" onClick={() => setDraft(toDraft(RECOMMENDED_OPTIONS))}>
            Back to the recommended settings
          </button>
          <label className="check">
            <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /> Always start with these settings
          </label>
          <button type="submit" disabled={busy}>
            Create the Game
          </button>
        </>
      )}

      {failed && (
        <p className="error" role="alert">
          {failed}
          <OverflowLink url={overflow} />
        </p>
      )}
    </form>
  );
}
