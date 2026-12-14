import { STATS_TIME_ZONE } from "./days.js";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import type { GameRecord, StatsSummary } from "./api.js";
import { useApi } from "./ApiContext.js";
import { Insights } from "./Insights.js";
import { Visitors } from "./Visitors.js";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { timeZone: STATS_TIME_ZONE, month: "short", day: "numeric", year: "numeric" }) : "—");
const dayAndTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { timeZone: STATS_TIME_ZONE, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
const mins = (m: number | null) => (m === null ? "—" : m < 1 ? "under 1 min" : m < 90 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1)} h`);

/**
 * The usage statistics (ADR-0005), for the admin: how many Hosts, Organizations, Games and people, how long Games
 * run, and where people came from. Deleted Games and Organizations still count; demos, test addresses, try-outs
 * and Games excluded here don't.
 */
export function StatsPage() {
  const api = useApi();
  const [stats, setStats] = useState<StatsSummary | "loading" | "notFound" | "failed">("loading");
  const [showAll, setShowAll] = useState(false);

  const reload = useCallback(
    () =>
      api.adminStats().then(
        (s) => setStats(s),
        () => setStats("failed"),
      ),
    [api],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  if (stats === "loading") return <p className="muted">Loading…</p>;
  if (stats === "notFound") return <p>There's nothing here.</p>;
  if (stats === "failed") return <p className="error">The statistics couldn't be loaded. Please reload the page.</p>;

  const { totals } = stats;
  const games = showAll ? stats.games : stats.games.filter((g) => !g.demo && !g.test);
  const figures: [string, string | number][] = [
    ["Games played", totals.gamesPlayed],
    ["Games finished", totals.gamesFinished],
    ["Games created", totals.gamesCreated],
    ["Hosts", totals.hosts],
    ["Hosts who created a Game", totals.hostsWhoCreated],
    ["Organizations", totals.organizations],
    ["People signed in", totals.people],
    ["Players in played Games", totals.players],
    ["…on their own phones", totals.signedInPlayers],
    ["Average Game", mins(totals.averageMinutes)],
    ["…not counting breaks", mins(totals.averageActiveMinutes)],
  ];

  return (
    <div className="stack admin">
      <Link to="/admin" className="back">
        ← Admin
      </Link>
      <section className="card" aria-label="Totals">
        <h2>Stats</h2>
        <p className="muted hint">
          A Game counts once it's played: started, with at least 4 Players and 3 Picks. Its length runs from the first
          Pick to End Game. Deleted Games and Organizations still count; demos, @example.com accounts and Games you
          exclude below don't.
        </p>
        <dl className="stat-tiles">
          {figures.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Visitors days={stats.visitors} />

      <Records records={stats.records} />

      <section className="card" aria-label="Every Game">
        <h2>Every Game</h2>
        <p className="muted hint">
          Newest first. Started is the first Pick, in Pacific time. Length runs from the first Pick to End Game; play
          time leaves out breaks of over 30 minutes. Opens and Steals don't count undone Picks. Screens is the most
          watching at once.
        </p>
        <label className="check">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Show demos and test accounts too
        </label>
        <div className="table-scroll">
          <table aria-label="Games in the statistics">
            <thead>
              <tr>
                <th>Game</th>
                <th>Host</th>
                <th>Created</th>
                <th>Started</th>
                <th>Length</th>
                <th>Play time</th>
                <th>Players</th>
                <th>Opens</th>
                <th>Steals</th>
                <th>Screens</th>
                <th>Photos</th>
                <th>Rating</th>
                <th>Counted</th>
                <th>Exclude</th>
              </tr>
            </thead>
            <tbody>
              {games.map((g) => (
                <tr key={g.id} aria-label={g.name}>
                  <td>
                    {g.name}
                    {g.deleted && <span className="muted"> (deleted)</span>}
                    {g.demo && <span className="muted"> (demo)</span>}
                  </td>
                  <td>{g.host ?? <span className="muted">—</span>}</td>
                  <td>{day(g.createdAt)}</td>
                  <td>{dayAndTime(g.firstPickAt)}</td>
                  <td>{g.endedAt === null && g.firstPickAt !== null ? <span className="muted">not ended</span> : mins(g.minutes)}</td>
                  <td>{g.endedAt === null ? "—" : mins(g.activeMinutes)}</td>
                  <td>
                    {g.players}
                    {g.signedInPlayers > 0 && <span className="muted"> ({g.signedInPlayers} on phones)</span>}
                  </td>
                  <td>{g.opens}</td>
                  <td>{g.steals}</td>
                  <td>{g.peakScreens || "—"}</td>
                  <td>{g.photos || "—"}</td>
                  <td>{g.rating === null ? "—" : `${g.rating} ★`}</td>
                  <td>{g.counted ? "Yes" : "—"}</td>
                  <td>
                    {!g.demo && !g.test && (
                      <input
                        type="checkbox"
                        aria-label={`Exclude ${g.name} from the stats`}
                        checked={g.excluded}
                        onChange={(e) => void api.adminExcludeFromStats(g.id, e.target.checked).then(reload)}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Insights insights={stats.insights} />

      <section className="card">
        <h2>Where people came from</h2>
        {stats.sources.length === 0 ? (
          <p className="muted">
            Nobody yet. Add <code>?ref=</code> to the links you share, such as <code>elephantexchange.app/?ref=linkedin</code>.
          </p>
        ) : (
          <div className="table-scroll">
            <table aria-label="Sources">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Visits</th>
                  <th>Signed in</th>
                </tr>
              </thead>
              <tbody>
                {stats.sources.map((s) => (
                  <tr key={s.ref}>
                    <td>{s.ref}</td>
                    <td>{s.visits}</td>
                    <td>{s.signUps}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Hosts</h2>
        {stats.hosts.length === 0 ? (
          <p className="muted">No played Games yet.</p>
        ) : (
          <div className="table-scroll">
            <table aria-label="Hosts">
              <thead>
                <tr>
                  <th>Host</th>
                  <th>Games played</th>
                  <th>Average Game</th>
                </tr>
              </thead>
              <tbody>
                {stats.hosts.map((h, i) => (
                  <tr key={h.email ?? `gone-${i}`}>
                    <td>{h.email ?? <span className="muted">(no longer signed up)</span>}</td>
                    <td>{h.games}</td>
                    <td>{mins(h.averageMinutes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Organizations</h2>
        {stats.organizations.length === 0 ? (
          <p className="muted">None yet.</p>
        ) : (
          <div className="table-scroll">
            <table aria-label="Organizations">
              <thead>
                <tr>
                  <th>Organization</th>
                  <th>Games played</th>
                </tr>
              </thead>
              <tbody>
                {stats.organizations.map((o, i) => (
                  <tr key={`${o.name}-${i}`}>
                    <td>
                      {o.name}
                      {o.deleted && <span className="muted"> (deleted)</span>}
                    </td>
                    <td>{o.games}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

    </div>
  );
}

const RECORDS: Record<GameRecord["record"], { title: string; unit: (n: number) => string }> = {
  players: { title: "Most Players", unit: (n) => `${n} Players` },
  longest: { title: "Longest (play time, breaks left out)", unit: (n) => `${n} min` },
  steals: { title: "Most Steals", unit: (n) => `${n} Steals` },
  peakScreens: { title: "Most screens at once", unit: (n) => `${n} screens` },
  photos: { title: "Most Photos", unit: (n) => `${n} Photos` },
};

/** The record holders: "the biggest party so far had 60 Players and took 1 h 40 min". Played Games only. */
function Records({ records }: { records: GameRecord[] }) {
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { timeZone: STATS_TIME_ZONE, month: "short", day: "numeric", year: "numeric" });
  return (
    <section className="card" aria-label="Records">
      <h2>Records</h2>
      <p className="muted hint">The top 5 played Games for each. Length is from the first Pick to End Game; "play" leaves out breaks.</p>
      {records.every((r) => r.top.length === 0) ? (
        <p className="muted">No played Games yet.</p>
      ) : (
        records.map((r) => (
          <div key={r.record} className="stack">
            <h3>{RECORDS[r.record].title}</h3>
            {r.top.length === 0 ? (
              <p className="muted">None yet.</p>
            ) : (
              <ol className="records" aria-label={RECORDS[r.record].title}>
                {r.top.map((g) => (
                  <li key={g.id}>
                    <strong>{RECORDS[r.record].unit(g.value)}</strong> · {g.name} · {day(g.playedAt)}
                    <span className="muted">
                      {" "}
                      · {g.players} Players
                      {g.minutes !== null && <> · {g.minutes} min ({g.activeMinutes} min play)</>}
                      {g.host && <> · {g.host}</>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))
      )}
    </section>
  );
}
