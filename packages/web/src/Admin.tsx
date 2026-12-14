import { STATS_TIME_ZONE } from "./days.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { AdminGame, AdminPerson, AdminVisitors, FrontPageAdmin } from "./api.js";
import { useApi } from "./ApiContext.js";
import { CommitLink } from "./System.js";

/** The smoke test's accounts: an address nobody can really have. */
const isTestAccount = (email: string) => email.toLowerCase().endsWith("@example.com");

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { timeZone: STATS_TIME_ZONE, month: "short", day: "numeric", year: "numeric" }) : "—");
const phaseWords = { setup: "Not started", playing: "In progress", finalRound: "Final Round", ended: "Finished" } as const;
/** "Ann Lee <ann@example.com>" for someone with a name in a Game, else just the address. */
const addressOf = (p: AdminPerson) => {
  const name = p.names[0]?.replace(/["<>]/g, "");
  return name ? `"${name}" <${p.email}>` : p.email;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Who made a Game, in words: someone signed in, the smoke test, or a demo visitor as the server reads them. */
const whoWords = { person: "Signed in", test: "Test", human: "Human", automated: "Automated", ours: "Ours", unsure: "Not sure" } as const;
type Who = AdminGame["who"];
/** Demo visitors' labels, in the order they're counted. */
const visitorKinds = ["human", "automated", "ours", "unsure"] as const;
const shortVisitor = (email: string) => email.replace(/@visitors\.invalid$/, "");
const onPage = (seconds: number) => (seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`);

/**
 * For the app's admins (ADMIN_EMAILS) only: who has signed in and what they've made, every Game, and deleting a
 * Game or the smoke test's leftovers. To anyone else it's an empty page.
 */
/** What Delete demo data would delete, counted before it's confirmed. */
type DemoData = { games: number; visitors: number; photos: number };
const isDemoData = (d: unknown): d is DemoData => typeof d === "object" && d !== null && "visitors" in d && "photos" in d;

export function AdminPage() {
  const api = useApi();
  const [people, setPeople] = useState<AdminPerson[] | "loading" | "notFound">("loading");
  const [games, setGames] = useState<AdminGame[]>([]);
  const [showTests, setShowTests] = useState(false);
  /** Only the Games (and demo visitors) of this kind; "all" for every one. */
  const [only, setOnly] = useState<Who | "all">("all");
  const [visitors, setVisitors] = useState<AdminVisitors | null>(null);
  const [deleting, setDeleting] = useState<AdminGame | "test data" | DemoData | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /**
   * The confirm and the result show at the top of the page, but the buttons that ask for them sit under a long
   * Games list: bring each into view, or a click looks like it did nothing.
   */
  const confirmRef = useRef<HTMLElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!deleting) return;
    confirmRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    yesRef.current?.focus({ preventScroll: true });
  }, [deleting]);
  useEffect(() => {
    if (done) doneRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [done]);

  /** The commit the server is running; undefined until known. */
  const [commit, setCommit] = useState<string | null | undefined>(undefined);
  const reload = useCallback(async () => {
    const [p, g, v, system] = await Promise.all([
      api.adminPeople(),
      api.adminGames(),
      api.adminVisitors().catch(() => "notFound" as const),
      api.adminSystem().catch(() => "notFound" as const),
    ]);
    setPeople(p);
    setGames(g === "notFound" ? [] : g);
    setVisitors(v === "notFound" ? null : v);
    setCommit(system === "notFound" ? undefined : (system.servers[0]?.commit ?? null));
  }, [api]);

  useEffect(() => {
    void reload();
  }, [reload]);

  if (people === "loading") return <p className="muted">Loading…</p>;
  if (people === "notFound") {
    return (
      <section className="card">
        <p>There's nothing here.</p>
        <Link to="/">Back to your games</Link>
      </section>
    );
  }

  const shownPeople = showTests ? people : people.filter((p) => !isTestAccount(p.email));
  const shownGames = (showTests ? games : games.filter((g) => !isTestAccount(g.host))).filter((g) => only === "all" || g.who === only);
  const shownVisitors = (visitors?.visitors ?? []).filter((v) => only === "all" || v.kind === only);
  const okToAsk = people.filter((p) => p.feedbackOk && !isTestAccount(p.email));

  async function confirmDelete() {
    if (isDemoData(deleting)) {
      const result = await api.adminDeleteDemoData();
      setDone(
        "error" in result
          ? result.error
          : `${result.backup ? `Backed up to ${result.backup}. ` : ""}Deleted ${plural(result.games, "demo game")}, ${plural(result.visitors, "visitor account")} and ${plural(result.photos, "photo")}.`,
      );
    } else if (deleting === "test data") {
      const result = await api.adminDeleteTestData();
      setDone(
        result
          ? `Deleted ${plural(result.people, "person", "people")}, ${plural(result.games, "game")} and ${plural(result.organizations, "organization")}.`
          : "Deleting test data failed, so nothing was deleted.",
      );
    } else if (deleting) {
      setDone((await api.adminDeleteGame(deleting.id)) ? `Deleted ${deleting.name}.` : `Deleting ${deleting.name} failed.`);
    }
    setDeleting(null);
    await reload();
  }

  return (
    <div className="stack admin">
      <Link to="/" className="back">
        ← Back to your games
      </Link>
      <section className="card">
        <h2>Admin</h2>
        <p>
          <Link to="/admin/stats">📊 Stats</Link> · <Link to="/admin/feedback">💬 Feedback</Link> · <Link to="/admin/system">🩺 System</Link>
        </p>
        {commit !== undefined && (
          <p className="muted">
            Running <CommitLink commit={commit} />
          </p>
        )}
        <p className="muted">
          {plural(people.filter((p) => !isTestAccount(p.email)).length, "person", "people")} signed in ·{" "}
          {plural(games.filter((g) => !isTestAccount(g.host)).length, "game")} · {okToAsk.length} OK to ask for feedback
        </p>
        <label className="check">
          <input type="checkbox" checked={showTests} onChange={(e) => setShowTests(e.target.checked)} />
          Show test accounts (@example.com)
        </label>
        <label className="inline">
          Show{" "}
          <select aria-label="Show games by" value={only} onChange={(e) => setOnly(e.target.value as Who | "all")}>
            <option value="all">Everyone's games</option>
            <option value="person">People who signed in</option>
            <option value="human">Demo visitors: human</option>
            <option value="automated">Demo visitors: automated</option>
            <option value="ours">Demo visitors: ours</option>
            <option value="unsure">Demo visitors: not sure</option>
            {showTests && <option value="test">Test accounts</option>}
          </select>
        </label>
        {done && (
          <p role="status" className="muted" ref={doneRef}>
            {done}
          </p>
        )}
      </section>

      <FrontPageSwitches />

      {deleting && (
        <section className="card" aria-label="Confirm" ref={confirmRef}>
          <p>
            {isDemoData(deleting)
              ? `${plural(deleting.games, "demo game")}, ${plural(deleting.visitors, "visitor account")}, ${plural(deleting.photos, "photo")}. Delete them? Real Games, and anyone's demo started in the last hour, stay. A backup is taken first.`
              : deleting === "test data"
                ? "Delete every @example.com account, with the Games they host and the Organizations they run?"
                : `Delete ${deleting.name} (${deleting.host}), with its Players, Posts, Photos and votes?`}{" "}
            This can't be undone, except from a backup.
          </p>
          <div className="inline">
            <button className="danger-solid" ref={yesRef} onClick={() => void confirmDelete()}>
              {isDemoData(deleting) ? "Yes, delete demo data" : deleting === "test data" ? "Yes, delete test data" : `Yes, delete ${deleting.name}`}
            </button>
            <button className="secondary" onClick={() => setDeleting(null)}>
              Keep it
            </button>
          </div>
        </section>
      )}

      <section className="card">
        <h2>People</h2>
        {okToAsk.length > 0 && (
          <p className="muted hint">
            OK to email for feedback, by the name they played under where there is one (ready to paste into an
            email's To line): <span className="select-all">{okToAsk.map(addressOf).join(", ")}</span>
          </p>
        )}
        <div className="table-scroll">
          <table aria-label="People">
            <thead>
              <tr>
                <th>Email</th>
                <th>Name in Games</th>
                <th>First seen</th>
                <th>Last sign-in</th>
                <th>Hosted</th>
                <th>Played in</th>
                <th>Organizations</th>
                <th>Feedback OK</th>
                <th>Read tip note</th>
              </tr>
            </thead>
            <tbody>
              {shownPeople.map((p) => (
                <tr key={p.email}>
                  <td>{p.email}</td>
                  <td>{p.names.join(", ") || "—"}</td>
                  <td>{day(p.firstSeen)}</td>
                  <td>{day(p.lastSignIn)}</td>
                  <td>{p.demoGames ? `${p.games} + ${p.demoGames} demo` : p.games}</td>
                  <td>{p.played}</td>
                  <td>{p.organizations.join(", ") || "—"}</td>
                  <td>{p.feedbackOk ? "Yes" : "—"}</td>
                  <td>{p.tipNoteRead ? "Yes" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {visitors && (
        <section className="card" aria-label="Demo visitors">
          <h2>Demo visitors</h2>
          <p className="muted hint">
            People trying the demo without signing in, each counted once however many demo games they make, over the
            last 7 days (their stand-in accounts go after that). Each is labelled by how
            their browser behaved: <strong>Human</strong> taps, scrolls and pauses like a person; <strong>Automated</strong>{" "}
            names itself as a headless or WebDriver browser, clicks without moving the mouse, or taps faster than anyone
            can read; <strong>Ours</strong> came with our marker (below); <strong>Not sure</strong> did too little to
            tell, or came before these labels. A rough guide, not proof: hover a label for why.
          </p>
          <p>
            {plural(visitors.visitors.length, "demo visitor")}:{" "}
            {visitorKinds.map((k) => `${visitors.visitors.filter((v) => v.kind === k).length} ${whoWords[k].toLowerCase()}`).join(" · ")}
          </p>
          {shownVisitors.length > 0 && (
            <div className="table-scroll">
              <table aria-label="Demo visitors">
                <thead>
                  <tr>
                    <th>Visitor</th>
                    <th>Who</th>
                    <th>Why</th>
                    <th>First seen</th>
                    <th>Demo games</th>
                    <th>Taps</th>
                    <th>On the page</th>
                  </tr>
                </thead>
                <tbody>
                  {shownVisitors.map((v) => (
                    <tr key={v.email}>
                      <td>{shortVisitor(v.email)}</td>
                      <td>
                        <span className={`who who-${v.kind}`}>{whoWords[v.kind]}</span>
                      </td>
                      <td>{v.why}</td>
                      <td>{day(v.firstSeen)}</td>
                      <td>{v.games}</td>
                      <td>{v.taps}</td>
                      <td>{onPage(v.seconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <details>
            <summary>Mark our own testing as ours</summary>
            <p className="muted hint">
              Open this link once in any browser we test or review with (a phone, a laptop, a reviewer's browser): for a
              year, its visits don't count as visitors and its demo games show as Ours. Adding <code>?ours=off</code> to
              any address undoes it. Keep it to ourselves: anyone with it would be counted as us.
            </p>
            <p className="select-all">{visitors.oursLink}</p>
            <p className="muted hint">
              Test scripts send a header instead: <code className="select-all">{`${visitors.oursHeader}: ${visitors.oursKey}`}</code> (the smoke
              test does when SMOKE_OURS_KEY is set to the key).
            </p>
          </details>
        </section>
      )}

      <section className="card">
        <h2>Games</h2>
        <div className="table-scroll">
          <table aria-label="Games">
            <thead>
              <tr>
                <th>Game</th>
                <th>Host</th>
                <th>Who</th>
                <th>Created</th>
                <th>Players</th>
                <th>State</th>
                <th>
                  <span className="visually-hidden">Delete</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shownGames.map((g) => (
                <tr key={g.id}>
                  <td>
                    <Link to={`/games/${g.id}`}>{g.name}</Link>
                    {g.demo && <span className="badge">Demo</span>}
                  </td>
                  <td>{g.host}</td>
                  <td>
                    <span className={`who who-${g.who}`} title={g.why || undefined}>
                      {whoWords[g.who]}
                    </span>
                  </td>
                  <td>{day(g.createdAt)}</td>
                  <td>{g.players}</td>
                  <td>{phaseWords[g.phase]}</td>
                  <td>
                    <button className="link danger" aria-label={`Delete ${g.name}`} onClick={() => setDeleting(g)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="inline">
          <button className="secondary" onClick={() => setDeleting("test data")}>
            Delete test data
          </button>
          {/* Counted first: the confirm says how many. */}
          <button
            className="secondary"
            onClick={() =>
              void api.adminDemoData().then((counts) => {
                if (counts) setDeleting(counts);
                else setDone("Couldn't count the demo data, so there's nothing to confirm. Try again in a moment.");
              })
            }
          >
            Delete demo data
          </button>
        </div>
      </section>
    </div>
  );
}

/**
 * The front page's counter strip and testimonials: each stays hidden until switched on here, and goes again when
 * switched off. Shows what each would put up, so it's clear before anyone sees it.
 */
export function FrontPageSwitches() {
  const api = useApi();
  const [state, setState] = useState<FrontPageAdmin | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api.adminFrontPage().then(
      (f) => setState(f === "notFound" ? null : f),
      () => setFailed(true),
    );
  }, [api]);

  async function turn(name: "counter" | "testimonials", on: boolean) {
    const next = await api.adminSetFrontPage(name, on);
    if (next) setState(next);
    else setFailed(true);
  }

  if (failed) return <p className="error">The front page switches couldn't be loaded. Please reload the page.</p>;
  if (!state) return null;
  const { games, steals, players } = state.counter.figures;
  return (
    <section className="card" aria-label="Front page">
      <h2>Front page</h2>
      <p className="muted">Both stay hidden until you switch them on.</p>
      <label className="check">
        <input type="checkbox" checked={state.counter.on} onChange={(e) => void turn("counter", e.target.checked)} />
        Show the swap counter
      </label>
      <p className="muted hint">
        It would show: {plural(games, "gift swap")} played · {plural(steals, "steal")} · {plural(players, "player")}. Real
        parties played to the end only: no demos, test accounts, try-outs with fewer than 4 players, or games you left out of the
        stats.
      </p>
      <label className="check">
        <input type="checkbox" checked={state.testimonials.on} onChange={(e) => void turn("testimonials", e.target.checked)} />
        Show testimonials
      </label>
      <p className="muted hint">
        {plural(state.testimonials.published, "quote")} approved. Choose which on the <Link to="/admin/feedback">Feedback</Link>{" "}
        page; up to 5 take turns on the front page.
      </p>
    </section>
  );
}
