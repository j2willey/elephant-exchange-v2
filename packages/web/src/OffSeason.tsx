import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { Api } from "./api.js";
import { useApi } from "./ApiContext.js";

/**
 * The off-season (docs/off-season.md): Elephant Exchange rests until next December. Nothing is emailed, so nobody can
 * sign in by email (except Jim). A Host can still run a lite party: they start with no email, type in every Player,
 * and keep a Host link to get back in; guests follow along on the Game's link, watching only.
 */

/** Asked once per page load: the answer doesn't change while the page is open. */
const asked = new WeakMap<Api, Promise<boolean>>();

/** Whether the site is resting for the season; false until the server says (and if it can't be asked). */
export function useOffSeason(): boolean {
  const api = useApi();
  const [offSeason, setOffSeason] = useState(false);
  useEffect(() => {
    let current = true;
    let answer = asked.get(api);
    if (!answer) {
      // A stand-in Api without site() (as in some tests) counts as in season.
      answer = Promise.resolve()
        .then(() => api.site())
        .then((s) => s.offSeason, () => false);
      asked.set(api, answer);
    }
    void answer.then((o) => current && setOffSeason(o));
    return () => {
      current = false;
    };
  }, [api]);
  return offSeason;
}

/** The page a Host link opens; the key itself rides after the #, so it never reaches a server log. */
export const HOST_KEY_PATH = "/host-key";
const KEY_STORE = "hostKey";
export const hostLink = (key: string) => `${window.location.origin}${HOST_KEY_PATH}#${key}`;

function keptKey(): string | null {
  try {
    return window.localStorage.getItem(KEY_STORE);
  } catch {
    return null;
  }
}
function keepKey(key: string) {
  try {
    window.localStorage.setItem(KEY_STORE, key);
  } catch {
    // shown once on the home screen anyway
  }
}

/** The season's note, for the front page and the places people would otherwise sign in. */
export function OffSeasonNote({ children }: { children?: ReactNode }) {
  return (
    <section className="card off-season-note" aria-label="Resting for the season">
      <h2>Thanks for stopping by!</h2>
      <p>
        Elephant Exchange is resting until next December. You can still <Link to="/try">try the demo</Link>, or run a
        lite party: you type in everyone's names and run the swap from your screen, and guests can follow the gifts on
        their phones if they like.
      </p>
      <p>
        If the full app would help your swap before then, <Link to="/contact">contact Jim</Link> and he can bring it back
        early.
      </p>
      {children}
    </section>
  );
}

/**
 * Off-season, in place of the sign-in form: start a lite party with no email. `adminForm` is the ordinary form, for
 * Jim, folded away behind a link.
 */
export function LiteHostStart({ heading, adminForm }: { heading: string; adminForm: ReactNode }) {
  const api = useApi();
  const navigate = useNavigate();
  const [status, setStatus] = useState<"idle" | "starting" | "tooMany" | "failed">("idle");
  const [jim, setJim] = useState(false);

  async function start() {
    setStatus("starting");
    const started = await api.startLiteHost().catch(() => "failed" as const);
    if (started === "tooMany" || started === "failed") return setStatus(started);
    if (started.hostKey) keepKey(started.hostKey);
    navigate("/");
  }

  if (jim) return <>{adminForm}</>;
  return (
    <section className="card stack" aria-label={heading}>
      <h2>{heading}</h2>
      <p>
        Elephant Exchange is resting until next December, so this season it runs lite: no email, no sign-up. You type in
        your Players' names and run the swap from this screen; guests can watch the gifts on their phones, with no chat
        and nothing to sign in to.
      </p>
      <p className="muted hint">You'll get a Host link to keep, to come back to your Game from this or another device.</p>
      {status === "tooMany" && (
        <p className="error" role="alert">
          Lots of parties started from here just now. Please try again in a few minutes.
        </p>
      )}
      {status === "failed" && (
        <p className="error" role="alert">
          Something went wrong. Please try again.
        </p>
      )}
      <button type="button" onClick={() => void start()} disabled={status === "starting"}>
        Start a lite party
      </button>
      <p className="muted hint">
        Want the full app, with invitations and guests playing from their phones? <Link to="/contact">Contact Jim</Link>.{" "}
        <button type="button" className="link" onClick={() => setJim(true)}>
          Jim? Sign in here
        </button>
      </p>
    </section>
  );
}

/** Off-season, where a guest would sign in to join, post or vote: watching is all there is. */
export function WatchOnlyNote({ onWatch }: { onWatch?: (() => void) | undefined }) {
  return (
    <section className="card stack" aria-label="Watching">
      <h2>Follow along</h2>
      <p>
        This is a lite party: the Host runs the swap, and you can watch every gift opened and stolen right here. There's
        nothing to sign in to.
      </p>
      {onWatch && (
        <button type="button" onClick={onWatch}>
          Watch the gifts
        </button>
      )}
      <p className="muted hint">Hosting this Game? Open the Host link you kept.</p>
    </section>
  );
}

/** On a lite Host's home: the Host link to keep, since there's no email to sign back in with. */
export function HostKeyCard() {
  const [key] = useState(keptKey);
  const [copied, setCopied] = useState(false);
  const link = key ? hostLink(key) : null;
  return (
    <section className="card stack host-key" aria-label="Your Host link">
      <h2>Your Host link</h2>
      {link ? (
        <>
          <p>
            Keep this link somewhere safe, such as a note or an email to yourself: it brings you back to your Games on
            any device. Anyone with it can run your Games, so don't share it.
          </p>
          <p>
            <code className="host-key-link">{link}</code>
          </p>
          <p className="inline">
            <button
              type="button"
              className="secondary"
              onClick={() =>
                void navigator.clipboard?.writeText(link).then(
                  () => setCopied(true),
                  () => {},
                )
              }
            >
              {copied ? "Copied" : "Copy the link"}
            </button>
          </p>
        </>
      ) : (
        <p className="muted">You came in with your Host link. Keep it: it's the way back to your Games on any device.</p>
      )}
    </section>
  );
}

/** Opens a Host link: signs this browser in as that lite Host, then goes to their home. */
export function HostKeyPage() {
  const api = useApi();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const key = hash.slice(1);
    if (!key) return setFailed(true);
    let current = true;
    void api.openHostKey(key).then(
      (ok) => {
        if (!current) return;
        if (!ok) return setFailed(true);
        keepKey(key);
        navigate("/", { replace: true });
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [api, navigate, hash]);
  if (!failed) return <p className="muted">Opening your Games…</p>;
  return (
    <section className="card">
      <h2>This Host link doesn't work</h2>
      <p>
        It may have been copied only in part, or it's more than 30 days old. <Link to="/contact">Contact Jim</Link> if you
        need your Game back.
      </p>
    </section>
  );
}
