import { CohostsPage } from "./Cohosts.js";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Link, Route, Routes, useLocation, useNavigate, useNavigationType, useSearchParams } from "react-router";
import { isReturnPath, type Api, type MyGame, type Session } from "./api.js";
import { useApi } from "./ApiContext.js";
import { AdminPage } from "./Admin.js";
import { DemoGame, DemoPage } from "./Demo.js";
import { GamePage } from "./GamePage.js";
import { InvitePage } from "./InvitePage.js";
import { GuidedPage } from "./Guided.js";
import { GameSettings } from "./GameSettings.js";
import { ConfirmDelete } from "./ConfirmDelete.js";
import { StatsPage } from "./Stats.js";
import { SystemPage } from "./System.js";
import { SAMPLE_GAME_ID, SamplePhone } from "./SamplePhone.js";
import { ContactForm, ContactPage, FeedbackPage } from "./Feedback.js";
import { AboutPage, HowItWorks, JoinPage, Landing, Playbook, TipLine } from "./Landing.js";
import { NewGame } from "./NewGame.js";
import { MyOrgs, OrgPage } from "./Orgs.js";
import { SignInForm, useSignedIn } from "./SignIn.js";
import { HOST_KEY_PATH, HostKeyCard, HostKeyPage } from "./OffSeason.js";
import mark from "./assets/brand-mark.webp";
import medallion from "./assets/medallion.webp";
import { Backdrop } from "./Backdrop.js";
import fireside from "./assets/looks/fireside.webp";
import { HighlightsPage } from "./HighlightsPage.js";
import { WatchScreen } from "./WatchScreen.js";
import { ShortTipList, TipList } from "./HostTips.js";
import { RemindMe } from "./RemindMe.js";
import { forgetTourGame, isTourGame, staleTourGames } from "./demo-scripts/leftovers.js";

/** The demo's pages, as the statistics count them (landingOf in the server's visitors.ts). */
export const isDemoPath = (path: string) => path === "/try" || path === "/sample" || path.startsWith("/guided/") || /^\/games\/[^/]+\/demo$/.test(path);

export function AppRoutes() {
  const api = useApi();
  const { search, pathname } = useLocation();
  // Where this visitor came from (?ref=linkedin on a shared link): noted on arrival, not on every page after.
  const arrivedWith = useRef(search);
  useEffect(() => {
    api.noteArrival(arrivedWith.current);
  }, [api]);
  // Reaching the demo, wherever they landed (the front page's Try a Demo, say): once a page load is enough, since
  // the server counts it once a visitor a day.
  const toldDemo = useRef(false);
  useEffect(() => {
    if (toldDemo.current || !isDemoPath(pathname)) return;
    toldDemo.current = true;
    api.noteDemo();
  }, [api, pathname]);
  return (
    <main className="page">
      <ScrollToTop />
      <TopBar />
      <NewVersionNotice />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/sign-in" element={<RedeemLink />} />
        <Route path="/invite" element={<InvitePage />} />
        <Route path="/login" element={<SignInPage />} />
        <Route path={HOST_KEY_PATH} element={<HostKeyPage />} />
        <Route path="/guide" element={<Playbook />} />
        {/* Its old name, still on links already shared. */}
        <Route path="/playbook" element={<Playbook />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/join" element={<JoinPage />} />
        <Route path="/try" element={<TryDemo />} />
        <Route path="/guided/:scriptId" element={<GuidedPage />} />
        <Route path={`/games/${SAMPLE_GAME_ID}`} element={<SamplePhone />} />
        <Route path="/sample" element={<SamplePhone />} />
        <Route path="/games/:id" element={<GamePage />} />
        <Route path="/games/:id/screen" element={<WatchScreen />} />
        <Route path="/games/:id/highlights" element={<HighlightsPage />} />
        <Route path="/games/:id/demo" element={<DemoPage />} />
        <Route path="/games/:id/settings" element={<GameSettings />} />
        <Route path="/games/:id/cohosts" element={<CohostsPage />} />
        <Route path="/orgs/:orgId" element={<OrgPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/admin/stats" element={<StatsPage />} />
        <Route path="/admin/system" element={<SystemPage />} />
        <Route path="/admin/feedback" element={<FeedbackPage />} />
      </Routes>
      <SiteFooter />
    </main>
  );
}

/**
 * After a deploy, a page still running the old app says a new version is ready, with a button to reload. It never
 * reloads a phone or laptop by itself: someone may be halfway through typing a Post or a Gift's name. The TV's
 * screen is different, since nobody types there and nobody is near it to tap: it reloads itself, once per new build
 * (should the reload somehow bring back the old app, it doesn't go round and round).
 */
function NewVersionNotice() {
  const api = useApi();
  const newBuild = useSyncExternalStore(api.onNewBuild, api.newBuild);
  const tv = /^\/games\/[^/]+\/screen$/.test(useLocation().pathname);
  useEffect(() => {
    if (!newBuild || !tv) return;
    const key = "ee-reloaded-for";
    try {
      if (sessionStorage.getItem(key) === newBuild) return;
      sessionStorage.setItem(key, newBuild);
    } catch {
      return; // can't remember having reloaded, so don't risk reloading forever
    }
    api.reloadPage();
  }, [api, newBuild, tv]);

  if (!newBuild || tv) return null;
  return (
    <div className="new-version" role="status">
      <span>A new version of Elephant Exchange is ready.</span>
      <button type="button" onClick={() => api.reloadPage()}>
        Reload
      </button>
    </div>
  );
}

/**
 * A new page opens at its top, as a browser's own links do: without this, a link far down one page (Watch a swap play
 * out, under How it works) opened the next one scrolled as far down. Back and Forward, and links to a #section, keep
 * their place.
 */
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const how = useNavigationType();
  useEffect(() => {
    if (how !== "POP" && !hash) window.scrollTo?.(0, 0);
  }, [pathname, how, hash]);
  return null;
}

/**
 * The app's name, with Sign in or Sign out at the far end. Sign out is on every page for someone signed in, except
 * inside a Game: there a guest could tap it by mistake mid-party, and the TV's scoreboard has no business signing out.
 * A signed-in Host's home has its own heading with the name and Sign out in it, so there's no bar above it.
 */
function TopBar() {
  const api = useApi();
  const { pathname, key } = useLocation();
  const [session, setSession] = useState<Session | null | "loading">("loading");
  const inGame = pathname.startsWith("/games/");

  useEffect(() => {
    if (inGame) return;
    let current = true;
    api.session().then(
      (s) => current && setSession(s ?? null),
      () => current && setSession(null),
    );
    return () => {
      current = false;
    };
    // `key`: checked again on every visit, such as straight after signing out.
  }, [api, key, inGame]);

  if (pathname === "/" && (session === "loading" || (session && !session.visitor))) return null;
  const signedIn = session !== null && session !== "loading";
  return (
    <div className="top-bar">
      <h1 className="brand">
        <Link to="/">
          <img className="brand-mark" src={mark} width={128} height={128} alt="" />
          Elephant Exchange
        </Link>
      </h1>
      {inGame ? null : signedIn ? (
        // Trying the demo isn't signing in, so a visitor ends the demo rather than signing out; away from the demo's
        // home, the way back to it sits beside End demo, which says why End demo is there at all.
        session.visitor ? (
          <span className="top-bar-actions">
            {pathname !== "/" && (
              <Link to="/" className="sign-out">
                Back to the demo
              </Link>
            )}
            <SignOutButton label="End demo" />
          </span>
        ) : (
          <SignOutButton />
        )
      ) : (
        // Signed out: the way back in, from any page (the front page's Create a New Game leads to the same place).
        pathname !== "/sign-in" &&
        pathname !== "/login" && (
          <Link to="/login" className="button secondary-button top-bar-sign-in">
            Sign in
          </Link>
        )
      )}
    </div>
  );
}

/** Signs out and goes home, where the front page shows (each page checks again who's signed in on a new visit). */
function SignOutButton({ label = "Sign out" }: { label?: string }) {
  const api = useApi();
  const navigate = useNavigate();
  return (
    <button className="link sign-out" onClick={() => void api.signOut().then(() => navigate("/"))}>
      {label}
    </button>
  );
}

/**
 * "Try the demo", from the front page: a demo Game belongs to someone, so a visitor signs in first and comes back
 * here, where the demo's one question (how many players) is waiting.
 */
function TryDemo() {
  const api = useApi();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    api.session().then((s) => current && setSignedIn(Boolean(s)));
    return () => {
      current = false;
    };
  }, [api]);
  if (signedIn === null) return <p className="muted">Loading…</p>;
  return (
    <div className="stack">
      <Backdrop />
      {!signedIn && (
        <section className="card">
          <h2>Try the demo</h2>
          <p className="muted">
            See how a swap runs with Elephant Exchange: watch the guided tour, or run a practice party of your own
            with made-up guests. No sign-up, nothing to install.
          </p>
        </section>
      )}
      <DemoGame startOpen />
    </div>
  );
}

/**
 * Which account this is, without printing the address on the page (it would be in every screenshot and screen
 * share of the home screen): shown only when asked for.
 */
function SignedInAs({ email }: { email: string }) {
  const [shown, setShown] = useState(false);
  return (
    <p className="signed-in-as">
      {shown ? <>Signed in as {email}</> : "Signed in"}{" "}
      <button type="button" className="link" onClick={() => setShown(!shown)}>
        {shown ? "Hide my email" : "Show my email"}
      </button>
    </p>
  );
}

/** A way to reach Jim, at the foot of the app's own pages (not a Game's: a guest's phone and the big screen stay uncluttered). */
function SiteFooter() {
  const { pathname } = useLocation();
  if (pathname.startsWith("/games/") || pathname === "/contact") return null;
  return (
    <footer className="site-footer">
      <Link to="/contact">Questions? Contact Jim</Link>
    </footer>
  );
}

function Home() {
  const api = useApi();
  const [session, setSession] = useState<Session | null | "loading">("loading");
  // Checked again on every visit, such as straight after signing out from the top of the page.
  const { key: visit } = useLocation();
  const [params] = useSearchParams();
  const smallGroup = params.has("small");

  useEffect(() => {
    let current = true;
    api.session().then((s) => {
      if (current) setSession(s ?? null);
    });
    return () => {
      current = false;
    };
  }, [api, visit]);

  if (session === "loading") return <p className="muted">Loading…</p>;
  if (!session) return <Landing />;
  if (session.visitor) {
    // Trying the demo without signing in: their demo Games, another demo, and the way to host a real party.
    return (
      <div className="stack home">
        <Backdrop />
        <section className="card home-welcome" aria-label="Welcome">
          <img className="home-medallion" src={medallion} width={640} height={640} alt="" />
          <div>
            <h2>Happy holidays!</h2>
            <p className="muted">You're trying the demo. To host your own party, sign in with your email: no password, nothing to install.</p>
          </div>
        </section>
        <SignInForm heading="Host your own party" next="/" />
        <BeforeYouHost />
        <DemoGame />
        <MyGames />
        {/* The front page's How it works, with its guided tour, so it isn't lost once someone tries the demo. */}
        <HowItWorks />
        <ContactForm />
      </div>
    );
  }

  // One column, few boxes (Tirth found the old two-column home too busy): the greeting with the app's name, the two
  // ways to start side by side, Your Games (with Organizations folded away inside it), and the small things at the foot.
  return (
    <div className="stack home">
      <Backdrop />
      <header className="card home-hero">
        <img className="home-medallion" src={medallion} width={640} height={640} alt="" />
        <div>
          <h1 className="home-title">Elephant Exchange</h1>
          <p className="muted">Happy holidays! Ready to get this year's gift swap going? Start a Game, or take the demo for a spin first.</p>
        </div>
        <SignOutButton />
      </header>
      <div className="home-actions">
        <NewGame
          session={session}
          smallGroup={smallGroup}
          onOptionsSaved={(myOptions, alwaysMyOptions) => setSession({ ...session, myOptions, alwaysMyOptions })}
        />
        <DemoGame />
      </div>
      <p className="home-guide">
        📖 New to hosting? <Link to="/guide">Read the Host's Guide</Link>: how the game works and how to run a smooth
        party, in five minutes.
      </p>
      {/* An off-season lite Host has no email to sign back in with: their Host link is the way (OffSeason.tsx). */}
      {session.liteHost && <HostKeyCard />}
      <MyGames>
        <MyOrgs />
      </MyGames>
      <footer className="home-foot" aria-label="About you">
        {!session.liteHost && <SignedInAs email={session.email} />}
        {!session.liteHost && (
          <label className="check">
            <input
              type="checkbox"
              checked={session.feedbackOk}
              onChange={(e) => {
                const ok = e.target.checked;
                setSession({ ...session, feedbackOk: ok });
                void api.setFeedbackOk(ok);
              }}
            />
            OK to contact me to ask how it went
          </label>
        )}
        <p className="inline">
          <Link to="/about">About Elephant Exchange</Link>
          {session.admin && <Link to="/admin">Admin</Link>}
        </p>
        <TipLine />
      </footer>
    </div>
  );
}

/** Ends a left-behind tour Game if it's mid-swap (a Game under way can't be deleted), then deletes it. Best effort. */
async function discardTourGame(api: Api, id: string, phase: MyGame["phase"]) {
  if (phase === "playing" || phase === "finalRound") await api.command(id, { type: "EndGame" }).catch(() => undefined);
  if (await api.deleteGame(id).catch(() => false)) forgetTourGame(id);
}

const phaseWords = { setup: "Not started", playing: "In progress", finalRound: "In progress", ended: "Finished" } as const;

/** The Games this person runs, as Host or Co-host, newest first; `children` go at the foot of the box. */
function MyGames({ children }: { children?: ReactNode }) {
  const api = useApi();
  const [mine, setMine] = useState<MyGame[] | "loading" | "failed">("loading");
  const [deleting, setDeleting] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api.myGames().then(
      (games) => {
        // The guided tour's Games aren't theirs to keep: hidden here, and deleted once left behind (leftovers.ts).
        const listed = new Set(games.map((g) => g.id));
        for (const id of staleTourGames()) {
          if (!listed.has(id)) forgetTourGame(id);
          else void discardTourGame(api, id, games.find((g) => g.id === id)!.phase);
        }
        if (current) setMine(games.filter((g) => !isTourGame(g.id)));
      },
      () => current && setMine("failed"),
    );
    return () => {
      current = false;
    };
  }, [api]);

  return (
    <section className="card">
      <h2>Your Games</h2>
      {mine === "loading" ? (
        <p className="muted">Loading…</p>
      ) : mine === "failed" ? (
        <p className="error">Your Games couldn't be loaded. Please reload the page.</p>
      ) : mine.length === 0 ? (
        <p className="muted">You haven't run any Games yet.</p>
      ) : (
        <ul className="my-games" aria-label="Your Games">
          {mine.map((g) => (
            <li key={g.id} aria-label={g.name}>
              <span className="row-with-delete">
                <Link to={`/games/${g.id}`}>{g.name}</Link>
                {/* Only the Host's: a Co-host helps run someone else's Game. */}
                {g.role === "host" && deleting !== g.id && (
                  <button className="link danger" aria-label={`Delete ${g.name}`} onClick={() => setDeleting(g.id)}>
                    Delete
                  </button>
                )}
              </span>
              <span className="muted">
                {phaseWords[g.phase]} · {g.players} {g.players === 1 ? "player" : "players"}
                {g.role === "cohost" && " · Co-host"}
              </span>
              {deleting === g.id && (g.phase === "playing" || g.phase === "finalRound") && (
                // A party may be under way: end it on purpose first; the delete question follows.
                <ConfirmDelete
                  question={`${g.name} is still in progress. End it first? Everyone keeps the Gift they're holding, and nobody else gets a turn.`}
                  yes="End the Game"
                  no="Keep playing"
                  onNo={() => setDeleting(null)}
                  onYes={async () => {
                    const result = await api.command(g.id, { type: "EndGame" });
                    if (result.ok) setMine((list) => (Array.isArray(list) ? list.map((x) => (x.id === g.id ? { ...x, phase: "ended" } : x)) : list));
                    return result.ok;
                  }}
                />
              )}
              {deleting === g.id && g.phase !== "playing" && g.phase !== "finalRound" && (
                <ConfirmDelete
                  question={`Delete ${g.name}, with its Players, Gifts, Posts, Photos and votes? This can't be undone.`}
                  yes={`Yes, delete ${g.name}`}
                  onNo={() => setDeleting(null)}
                  onYes={async () => {
                    const ok = await api.deleteGame(g.id);
                    if (ok) {
                      setDeleting(null);
                      setMine((list) => (Array.isArray(list) ? list.filter((x) => x.id !== g.id) : list));
                    }
                    return ok;
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}

/** The three things before the party, for someone about to host: the days before the party are when they help. */
function BeforeYouHost() {
  return (
    <section className="card before-you-host" aria-label="Before the party">
      <h2>Before the party</h2>
      <p className="muted">Three tips that make the swap go well, best done a few days ahead. The last one is optional, but recommended.</p>
      <TipList />
      <RemindMe />
    </section>
  );
}

/**
 * Signing in to host, from the front page's Create a New Game and the top bar's Sign in: no password, an emailed link.
 * About to host (?host), it's two halves on a laptop: the three things before the party over a holiday picture on the
 * left, the sign-in form on the right. On a phone the form comes first and the three follow it.
 */
function SignInPage() {
  const signedIn = useSignedIn();
  const [params] = useSearchParams();
  const hosting = params.has("host");
  // From an older "?small" link: back on the Host's home, New Game opens with the small-group settings.
  const home = params.has("small") ? "/?small" : "/";
  const navigate = useNavigate();
  useEffect(() => {
    if (signedIn === true) navigate(home, { replace: true });
  }, [signedIn, navigate, home]);
  if (signedIn !== false) return <p className="muted">Loading…</p>;
  if (!hosting)
    return (
      <div className="stack">
        <Backdrop />
        <SignInForm heading="Sign in to host a Game" next={home} />
        <NewHere />
      </div>
    );
  return (
    <div className="stack host-sign-in">
      <Backdrop />
      <div className="host-split">
        <div className="host-split-form stack">
          <SignInForm heading="Sign in to create a Game" next={home} step="Step 1 of 2 · then name your Game" />
          <p className="host-split-guide">
            New to hosting? <Link to="/guide">Read the Host's Guide</Link>
          </p>
        </div>
        {/* About to host, so this is when the three things help: days before the party, not on the day. */}
        <section className="host-split-tips" aria-label="Before the party" style={{ backgroundImage: `url(${fireside})` }}>
          <h2>Host your swap</h2>
          <p className="host-split-sub">Two minutes to set up. Best done a few days before the party.</p>
          <ShortTipList />
          <RemindMe />
        </section>
      </div>
      <NewHere />
    </div>
  );
}

function NewHere() {
  return (
    <section className="card">
      <p className="muted">
        New here? Signing in is all it takes to host a Game: no password, nothing to install. Going to a party instead?{" "}
        <Link to="/join">Got a link from your host?</Link>
      </p>
    </section>
  );
}

function RedeemLink() {
  const api = useApi();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // "reopened": the link was opened before, maybe by someone it was forwarded to; `hint` is whose it is.
  const [state, setState] = useState<"signingIn" | "failed" | "notMe" | { reopened: string }>("signingIn");
  const token = params.get("token");
  const next = params.get("next");
  const back = next && isReturnPath(next) ? next : null;
  // Sent only once, even when React runs effects twice in development: each use opens another session.
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const goOn = () => navigate(back ?? "/", { replace: true });
    // This browser may be signed in already (the same link opened here before, or a newer one): then a link
    // that's expired, or already opened, doesn't matter, and it carries on to where the link was going.
    const signedInAnyway = (otherwise: () => void) =>
      api.session().then(
        (session) => (session && !session.visitor ? goOn() : otherwise()),
        otherwise,
      );
    if (!token) return void signedInAnyway(() => setState("failed"));
    api.redeemLink(token).then(
      (session) => {
        if (!session) return void signedInAnyway(() => setState("failed"));
        if ("reopened" in session) return void signedInAnyway(() => setState(session));
        goOn();
      },
      () => setState("failed"),
    );
  }, [api, navigate, token, back]);

  async function itsMe() {
    if (!token) return;
    setState("signingIn");
    const session = await api.redeemLink(token, true).catch(() => undefined);
    if (session && "email" in session) navigate(back ?? "/", { replace: true });
    else setState("failed");
  }

  const toGame = back?.startsWith("/games/") ?? false;
  /** A new link, to their own address, going where this one was going (such as back to the Game). */
  const ownLink = (heading: string) => <SignInForm {...(back ? { next: back } : {})} heading={heading} />;

  if (state === "signingIn") return <p className="muted">Signing you in…</p>;
  if (state === "notMe") return ownLink(toGame ? "Get your own link to the Game" : "Sign in with your own email");
  if (state === "failed")
    return (
      <>
        <p className="error" role="alert">
          This sign-in link has expired (they last 15 minutes). Ask for a new one below
          {toGame ? ", and it will bring you back to the Game." : "."}
        </p>
        {ownLink(toGame ? "Get a new link to the Game" : "Sign in")}
      </>
    );
  return (
    <section className="card stack" aria-label="Is this you?">
      <h2>Is this you?</h2>
      <p>
        This link has been opened already. It signs in as <strong>{state.reopened}</strong>, and everything you post or
        play here will be as them.
      </p>
      <div className="inline">
        <button type="button" onClick={() => void itsMe()}>
          Yes, that's my email
        </button>
        <button type="button" className="secondary" onClick={() => setState("notMe")}>
          No, someone sent me this link
        </button>
      </div>
    </section>
  );
}
