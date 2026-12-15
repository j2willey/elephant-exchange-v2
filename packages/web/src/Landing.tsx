import { RECOMMENDED_OPTIONS, type GameOptions } from "@elephant/rules";
import { OPTION_HELP } from "./GameOptionFields.js";
import { useEffect, useState, type FormEvent } from "react";
import type { FrontPage, SwapCounter, Testimonial } from "./api.js";
import { useApi } from "./ApiContext.js";
import { Link, useLocation, useNavigate } from "react-router";
import medallion from "./assets/medallion.webp";
import { Backdrop } from "./Backdrop.js";
import party from "./assets/landing-party.webp";
import { HOST_SIGN_IN, TipList } from "./HostTips.js";
import { RemindMe } from "./RemindMe.js";
import { HowItWorksSketch } from "./HowItWorksSketch.js";
import { OffSeasonNote, useOffSeason } from "./OffSeason.js";

/** The guided tour, playing by itself: the quickest way to see a whole swap. */
const TOUR = "/guided/happy-path?autoplay";

/** Each "sound familiar?" moment, and what the app does about it: problem on the left, answer on the right. */
const PAIRS = [
  {
    problem: "Every turn, someone wanders the room asking who has what before they decide whether to steal.",
    icon: "⚡",
    title: "Turns move faster",
    answer:
      "Every opened gift is on the big screen with its holder and how many steals it has left. People decide from their seats, and the next name is already on deck.",
  },
  {
    problem: "From the back, nobody can see what that gift card was for, or what was in the box that just got opened.",
    icon: "📺",
    title: "The back row sees what the front row sees",
    answer:
      "Every gift goes up on the big screen the moment it's opened. On top of that, guests can post photos and comments from their phones, and a photo attaches to the gift it shows: anyone can tap a gift and see what it is, and who's grinning about it. Friendly emoji too (yes, there's a leg lamp).",
  },
  {
    problem: "Was that one stolen twice or three times? Cue the argument.",
    icon: "⚖️",
    title: "The app keeps track of the rules",
    answer:
      "Steal limits, frozen gifts, no take-backs and a final round for the first few players: the app tracks them all and won't allow a move that breaks one. Fewer debates.",
  },
  {
    problem: "By the end, part of the room has drifted off to the snacks.",
    icon: "⭐",
    title: "The whole room stays in it",
    answer:
      "Guests stay engaged from the first gift to the last: following along on their phones, they can star the gifts they're after, see who's on deck, and vote for the Worst Gift at the end.",
  },
] as const;

/**
 * The front page, for a signed-out visitor: what Elephant Exchange is and the ways in (the demo, hosting, a guest's
 * code), each problem it helps with beside how, and how it works. Kept short on purpose (Tirth found the old one too
 * much): the three things before the party live in the Host's Guide, and Jim's note on the About page.
 */
export function Landing() {
  const shown = useFrontPage();
  const offSeason = useOffSeason();
  return (
    <div className="stack landing">
      {/* The party itself, softened, behind the whole page: what the app is for, before a word is read. */}
      <div className="landing-backdrop" style={{ backgroundImage: `url(${party})` }} aria-hidden="true" />
      {offSeason && <OffSeasonNote />}
      <section className="landing-hero" aria-label="What it is">
        <img
          className="landing-party"
          src={party}
          width={1024}
          height={434}
          alt="A big office holiday party in full swing: a room of round tables, a pile of wrapped gifts half picked over, guests holding up the gifts they opened, and the scoreboard on the TV at the far end"
        />
        <img className="landing-medallion" src={medallion} width={640} height={640} alt="" />
        <p className="landing-tagline">Keep the whole room in your White Elephant gift swap.</p>
        <p className="landing-lede">
          One laptop adds a big screen to your swap: the whole room sees each opened gift, its holder and steals left,
          so people decide from their seats and turns move faster. Guests are welcome to follow along and post photos on
          phones, which are optional.
        </p>
        {/* Hosting is the main action, on a button; the demo beside it; watching a swap a link just under them. */}
        <div className="landing-ctas">
          <Link to={HOST_SIGN_IN} className="button">
            {offSeason ? "Host a lite party" : "Create a New Game"}
          </Link>
          <Link to="/try" className="button secondary-button">
            Try a Demo
          </Link>
        </div>
        <p className="landing-watch">
          <Link to={TOUR}>
            <span aria-hidden="true">▶ </span>Watch a swap play out
          </Link>{" "}
          <span className="muted">(about five minutes, pause any time)</span>
        </p>
        {!offSeason && <p className="landing-ready muted">Best created a few days before the party, so guests can sign up ahead.</p>}
        <p className="landing-party-link">
          <strong>Invited to a swap?</strong> Bring one wrapped gift; there's nothing else to do.{" "}
          <a href="#invited">More for guests</a> · <Link to="/join">Have your game's link?</Link>
        </p>
        <OpenGame compact />
      </section>

      {shown.counter && <CounterStrip counter={shown.counter} />}

      <section className="card landing-problem" aria-label="Sound familiar?">
        <p>
          White Elephant swaps are a great tradition. With fifty people, a pile of wrapped gifts and a rule everyone
          remembers a little differently, they can also start to drag.
        </p>
        <div className="landing-pairs-head" aria-hidden="true">
          <h2>Sound familiar?</h2>
          <h2>How Elephant Exchange helps</h2>
        </div>
        <ul className="landing-pairs">
          {PAIRS.map((p) => (
            <li key={p.title}>
              <p className="landing-pain">{p.problem}</p>
              <div className="landing-help">
                <h3>
                  {p.icon} {p.title}
                </h3>
                <p>{p.answer}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="landing-install">
          <strong>📱 Nothing to install.</strong> It runs in the browser: you run it from a laptop, and guests who'd like
          to follow along scan the QR code on the big screen. Nobody needs a phone to play. Guests can watch from the QR code
          with no sign-in. Only the host, and guests who'd like to post or vote, sign in with an emailed link. Free.
        </p>
      </section>

      <HowItWorks />

      <GuestIntro />

      <Testimonials said={shown.testimonials} />

      <p className="muted hint landing-privacy">
        We count how the app is used (how many Games, how long they run) to keep it working well. We never sell or share
        anything about you. <Link to="/about">About Elephant Exchange</Link>
      </p>
    </div>
  );
}

/** How it works: the sketch, the guided tour and the four steps. On the front page, and on a demo visitor's home. */
export function HowItWorks() {
  return (
    <section className="card" aria-label="How it works">
      <h2>How it works</h2>
      <HowItWorksSketch />
      <p className="landing-watch">
        See it for yourself:{" "}
        <Link to={TOUR}>
          <span aria-hidden="true">▶ </span>Watch a swap play out
        </Link>
        , eight friends from the first gift to the last. Short on time?{" "}
        <Link to="/guided/host-quick?autoplay">The one-minute version</Link>.
      </p>
      <ol className="landing-steps">
        <li>
          <strong>Create a Game a few days ahead</strong> and paste in your guest list, or send the link so guests who'd
          like to can sign themselves up on their phones.
        </li>
        <li>
          <strong>Put the scoreboard on the big screen</strong> (a TV or projector). Guests who'd like to can scan its QR code to follow along and post from their phones. Guests' phones can't change the game: only you and your Co-hosts can.
        </li>
        <li>
          <strong>Call names, open gifts and make steals</strong> from the Host console on your laptop. The scoreboard keeps up, so nobody loses track.
        </li>
        <li>
          <strong>Guests follow along on their phones</strong> if they'd like: star the gifts they're after, post photos,
          vote for the Worst Gift.
        </li>
      </ol>
      <p className="muted">
        Made for big rooms: office parties, conference rooms, banquet halls and clubs, anywhere people sit in rows or a
        wide circle and can't see what was just opened.{" "}
        <Link to="/guide">Read the Host's Guide</Link> for running a smooth one, starting with the{" "}
        <Link to="/guide#before-the-party">three tips for before the party</Link>. Expecting a crowd? It covers{" "}
        <Link to="/guide#keeping-it-moving">pacing a big swap</Link> and{" "}
        <Link to="/guide#your-team">who does what on the day</Link> too.
      </p>
    </section>
  );
}

/** A guest with the Host's link or code but not the QR code: from "Going to a party?" on the front page. */
export function JoinPage() {
  return (
    <div className="stack">
      <Backdrop />
      <GuestIntro />
      <OpenGame />
    </div>
  );
}

/** A guest's side of it, on the front page and on /join: what to bring, how to get in, and that a phone is optional. */
function GuestIntro() {
  return (
    <section className="card guest-intro" id="invited" aria-label="Invited to a swap?">
      <h2>Invited to a swap?</h2>
      <p>
        Nothing to do before the party, unless your host asks you to sign up ahead. On the day, scan the QR code on the
        big screen if you'd like to follow along.
      </p>
      <ul className="landing-steps">
        <li>
          <strong>Bring one wrapped gift.</strong> Your host sets the price.
        </li>
        <li>
          <strong>Scan the QR code</strong> on the big screen, open the link your host sent, or type the party keyword your host gives out.
        </li>
        <li>
          <strong>Phones are optional</strong> and there's nothing to install. The big screen shows everyone everything.
        </li>
        <li>
          <strong>Play, or just watch.</strong> Star the gifts you're after, post photos, and vote for the Worst Gift if
          you'd like.
        </li>
      </ul>
      <p className="landing-watch">
        <Link to="/guided/guest-quick?autoplay">
          <span aria-hidden="true">▶ </span>See a swap from a guest's side
        </Link>{" "}
        <span className="muted">(under a minute)</span>
      </p>
    </section>
  );
}

/**
 * About Elephant Exchange: who made it and why, Jim's note and a tip link, and what's counted. Linked from the front
 * page and the Host's home.
 */
export function AboutPage() {
  return (
    <article className="stack about">
      <Backdrop />
      <header className="card home-welcome">
        <img className="home-medallion" src={medallion} width={640} height={640} alt="" />
        <div>
          <Link to="/" className="back">
            ← Home
          </Link>
          <h2>About Elephant Exchange</h2>
          <p className="muted">
            A big screen, and phones for whoever would like one, for a party's own White Elephant gift swap. Free, and
            nothing to install.
          </p>
          <p className="muted">
            Running it for work? Make a practice Game the day before, and keep the <Link to="/guide">Host's Guide</Link>{" "}
            open on the day.
          </p>
        </div>
      </header>
      <TipJar />
      <section className="card" aria-label="What's counted">
        <h3>What's counted</h3>
        <p>
          We count how the app is used (how many Games, how long they run) to keep it working well. We never sell or
          share anything about you.
        </p>
      </section>
      <p className="inline">
        <Link to="/try" className="button">
          <span aria-hidden="true">▶ </span>Try a Demo
        </Link>
        <Link to="/guide" className="button secondary-button">
          📖 The Host's Guide
        </Link>
      </p>
    </article>
  );
}

/** Where tips go: a tip page, so nobody ever sees Jim's own accounts and nothing is ever paid back out. */
const TIP_URL = "https://ko-fi.com/jimwilley";

/**
 * Jim's short note and a tip link, on the pages Hosts read (never in a Game, where guests are). No strings: nothing
 * is bought, and it's free either way.
 */
export function TipJar() {
  return (
    <section className="card tip-jar" aria-label="A note from Jim">
      <h3>A note from Jim</h3>
      <p>
        I built Elephant Exchange for my own holiday party, and I hope it helps yours. It runs on a server in the cloud.
        A small tip helps cover the cost and keeps it running for everyone this season. No strings attached, and it's
        free either way.
      </p>
      <TipLine />
    </section>
  );
}

/** On the Host's home, at the foot, by itself, and in the tip jar: for a Host who'd like to leave a tip. */
export function TipLine() {
  return (
    <p className="tip-line">
      Enjoying Elephant Exchange?{" "}
      <a href={TIP_URL} target="_blank" rel="noopener noreferrer">
        ☕ Leave a tip
      </a>
    </p>
  );
}

/**
 * v1's "Join Existing": a guest who has the Host's link, or the party keyword the Host gave out, but can't scan the QR
 * code (a locked-down work phone, say) goes straight to the Game. On /join, and in short on the front page.
 */
function OpenGame({ compact = false }: { compact?: boolean }) {
  const api = useApi();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const link = looksLikeLink(text);
  const id = link ? gameIdFrom(text) : null;
  const oddWord = !link && text.trim() !== "" && !/^[\p{L}\p{N} '’-]+$/u.test(text.trim());
  const hint = answer ?? (link && !id ? notAGameLink(text) : oddWord ? "That doesn't look like a party keyword or a game link." : null);

  async function open(e: FormEvent) {
    e.preventDefault();
    if (id) return navigate(`/games/${id}`);
    if (link || !text.trim()) return;
    setLooking(true);
    const found = await api.findByKeyword(text);
    setLooking(false);
    if (found === "tooMany") return setAnswer("That's a lot of tries. Please wait a while, or ask your host for the game's link.");
    if (found === "none") return setAnswer("No party is using that keyword right now. Check the spelling and capitals with your host.");
    navigate(`/games/${found.gameId}`);
  }

  const field = (
    <>
      <label htmlFor={compact ? "party-keyword" : "game-link"}>{compact ? "Party keyword" : "Party keyword or game link"}</label>
      <div className="open-game-row">
        <input
          id={compact ? "party-keyword" : "game-link"}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder={compact ? "Exactly as your host wrote it" : undefined}
          aria-describedby={hint ? "game-link-hint" : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setAnswer(null);
          }}
        />
        <button type="submit" disabled={looking || !text.trim() || (link && !id) || oddWord}>
          {compact ? "Go" : "Open the Game"}
        </button>
      </div>
      {hint && (
        <p id="game-link-hint" className="muted hint" role="status">
          {hint}
        </p>
      )}
    </>
  );

  if (compact)
    return (
      <form className="landing-party-link open-game open-game-compact" aria-label="Find your party" onSubmit={open}>
        {field}
      </form>
    );
  return (
    <form className="card stack open-game" aria-label="Open a Game" onSubmit={open}>
      <h2>Got a keyword or link from your host?</h2>
      <p className="muted">Scan the QR code on the big screen, type the party keyword your host gave out, or paste the link your host sent.</p>
      {field}
    </form>
  );
}

/** The counter strip and testimonials, as far as the admin has switched them on: nothing until then. */
function useFrontPage(): FrontPage {
  const api = useApi();
  const [shown, setShown] = useState<FrontPage>({ counter: null, testimonials: [] });
  useEffect(() => {
    let current = true;
    api.frontPage().then((f) => current && setShown(f));
    return () => {
      current = false;
    };
  }, [api]);
  return shown;
}

/** How many real swaps have been played to the end, the steals and the Players: shown once the admin switches it on. */
function CounterStrip({ counter }: { counter: SwapCounter }) {
  const figures = [
    [counter.games, "gift swap played", "gift swaps played"],
    [counter.steals, "steal", "steals"],
    [counter.players, "player", "players"],
  ] as const;
  return (
    <section className="landing-counter" aria-label="Swaps played so far">
      <ul>
        {figures.map(([n, one, many]) => (
          <li key={many}>
            <strong>{n.toLocaleString()}</strong> <span>{n === 1 ? one : many}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** How long each quote stays before the next one fades in. */
export const QUOTE_MS = 8000;
/** At most this many quotes take turns. */
const QUOTES = 5;

/**
 * What Hosts and guests said, in their own words: only those Jim published, with their OK, once he's switched them
 * on. One at a time, taking turns gently (never a ticker); paused while a pointer or focus is on it, and not moving
 * by itself at all for anyone who asked for reduced motion. Hidden until there's one.
 */
function Testimonials({ said }: { said: Testimonial[] }) {
  const quotes = said.slice(0, QUOTES);
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    if (quotes.length < 2 || paused || still) return;
    const timer = setInterval(() => setAt((i) => (i + 1) % quotes.length), QUOTE_MS);
    return () => clearInterval(timer);
  }, [quotes.length, paused, still]);
  if (quotes.length === 0) return null;
  const t = quotes[at % quotes.length]!;
  return (
    <section
      aria-label="What people say"
      className="landing-testimonials"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <h2 className="landing-section-title">What people say</h2>
      <figure key={at % quotes.length} className="card testimonial" aria-live="polite">
        {t.rating !== null && <p className="testimonial-stars" aria-label={`${t.rating} stars`}>{"★".repeat(t.rating)}</p>}
        <blockquote>“{t.quote}”</blockquote>
        <figcaption className="muted">
          — {t.name ?? (t.kind === "host" ? "A Host" : "A guest")}
          {t.name && <>, {t.kind === "host" ? "Host" : "guest"}</>}
        </figcaption>
      </figure>
      {quotes.length > 1 && (
        <div className="testimonial-dots" role="group" aria-label="Choose a quote">
          {quotes.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Quote ${i + 1} of ${quotes.length}`}
              aria-current={i === at % quotes.length ? "true" : undefined}
              onClick={() => setAt(i)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** A Game's id from its link (any page of it: the Game, its scoreboard) or from the id on its own. */
/** Why pasted text isn't a Game's link: the homepage's own address is the usual mix-up. */
function notAGameLink(text: string): string {
  const homepage = /^(https?:\/\/)?(www\.)?elephantexchange\.app\/?([?#].*)?$/i.test(text.trim()) || text.trim() === window.location.origin || text.trim() === `${window.location.origin}/`;
  return homepage
    ? "That's the Elephant Exchange homepage. Ask your host for your game's link, or scan the QR code at the party."
    : "That doesn't look like a game link. It has /games/ in it.";
}

/** Whether what someone typed is a link or a Game's id (which has a dot in it), not a party keyword. */
function looksLikeLink(text: string): boolean {
  return /[./:]/.test(text.trim());
}

function gameIdFrom(text: string): string | null {
  const trimmed = text.trim();
  const fromLink = trimmed.match(/\/games\/([A-Za-z0-9._-]+)/);
  if (fromLink) return fromLink[1]!;
  return /^[A-Za-z0-9._-]{4,64}$/.test(trimmed) ? trimmed : null;
}

const SETTINGS_EXPLAINED: [keyof GameOptions, string][] = [
  ["activeSlots", "Players taking a turn at once"],
  ["maxSteals", "Steals before a Gift is Frozen"],
  ["turnSeconds", "Seconds per turn"],
  ["rosterMode", "Who adds the Players?"],
  ["approveNames", "Approve names"],
  ["moderation", "Chat posting"],
];
const RECOMMENDED_WORDS: Record<keyof GameOptions, string> = {
  activeSlots: String(RECOMMENDED_OPTIONS.activeSlots),
  maxSteals: String(RECOMMENDED_OPTIONS.maxSteals),
  turnSeconds: `${RECOMMENDED_OPTIONS.turnSeconds} seconds`,
  rosterMode: RECOMMENDED_OPTIONS.rosterMode === "host" ? "I'll enter them, or let them in from a waiting room" : "Players sign up on their phones and go straight in",
  approveNames: RECOMMENDED_OPTIONS.approveNames ? "on" : "off",
  moderation: { open: "Open", approval: "Approval", paused: "Paused" }[RECOMMENDED_OPTIONS.moderation],
};

/** v1's Host's Guide, brought up to date: how to run a smooth 20+ person exchange with this app. */
export function Playbook() {
  // Arriving at a section (as /guide#before-the-party, from the front page): the browser looked for it before it was drawn.
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash]);
  return (
    <article className="stack playbook">
      <Backdrop />
      <header className="card home-welcome">
        <img className="home-medallion" src={medallion} width={640} height={640} alt="" />
        <div>
          <Link to="/" className="back">
            ← Home
          </Link>
          <h2>Host's Guide</h2>
          <p className="muted">
            How the game works, and how to run a smooth exchange for a big party, 25 people or more. A five-minute read;
            every setting is explained at the end.
          </p>
        </div>
      </header>

      <section className="card">
        <h3>🐘 How the game works</h3>
        <p>
          Everyone brings one wrapped gift, and the gifts go in a pile. Players are called in a random order. On your turn
          you either <strong>open</strong> a gift from the pile or <strong>steal</strong> one that's already been opened.
        </p>
        <p>
          If your gift is stolen, you go again straight away: open a new gift or steal a different one. That's where the
          fun is: a good gift can change hands several times while the room cheers or groans.
        </p>
        <p>
          Two rules keep it fair and moving. <strong>The Steal limit:</strong> after a set number of Steals (three is
          classic) a Gift is <strong>Frozen</strong>, and whoever holds it keeps it. <strong>No take-backs:</strong> you
          can't steal back the Gift that was just taken from you. When everyone has had a turn and holds one Gift, the
          game is over.
        </p>
        <p>
          The app keeps track of all of it: whose turn it is, who holds what, how many Steals each Gift has had. You call
          the names and enjoy the party.
        </p>
      </section>

      <section className="card" id="before-the-party">
        <h3>📋 Before the party</h3>
        <p>Three tips make the biggest difference, and they all happen before anyone arrives. The extra gifts are optional, but they make for a fun finish:</p>
        <TipList />
        <RemindMe />
        <p>
          <strong>Setting up.</strong> Start a Game and name it after your party. Use the recommended settings, or customize them: each one has an ⓘ
          that explains it, and they're all explained at the end of this page too. Tick{" "}
          <strong>Always start with these settings</strong> and your next Game starts with them in one tap. Nothing is
          fixed: you can change any setting later in the Game's Settings, even mid-party.
        </p>
        <p>
          <strong>The guest list.</strong> Paste it straight from an email or a spreadsheet, one person per line. Add an
          email after a name (<em>Ann Lee, ann@example.com</em>), or with ✉ beside a name later, and whoever signs in with
          that email plays as Ann from her own phone. Or let guests add themselves from their phones while they eat
          appetizers, by turning on sign-up in Settings.
        </p>
        <p>
          <strong>Inviting.</strong> 🔗 Invite on your console has the QR code, the link, and{" "}
          <strong>Copy invitation</strong>: a few lines with the Game's name, When &amp; where and the link, to paste into
          your own email or team chat. Anyone who opens the link gets a welcome: their name, their email, and whether they
          brought a gift; or <em>Just watch</em>, with no email needed. For people on your guest list,{" "}
          <strong>✉ Email invitations</strong> sends each one a link of their own that signs them in as themselves. It
          comes from Elephant Exchange's address, so it may land in spam; the shared link works for them just as well,
          with the same email. Beside each name you'll see <em>not yet</em>, <em>✉ invited</em> or <em>✓ in</em>.
        </p>
        <p>
          <strong>Brought a gift, but not on your list?</strong> When you let the Players in yourself, a guest can ask to
          play from their phone. They wait under <em>Waiting room</em> on your console until you tap <em>Let in</em>, or{" "}
          <em>Let everyone in</em>. It's a moment to check with anyone you don't know: did they bring a gift?
        </p>
        <p id="party-keyword">
          <strong>Set a party keyword.</strong> Some phones can't scan a QR code or open links (locked-down work phones
          especially). In ⚙ Settings, give your Game a short word, such as <em>Saklan</em>: the big screen shows it under
          the QR code, and anyone can go to the Elephant Exchange front page, type it exactly as you wrote it (capitals
          too), and land in your Game. Make it plain: put it on a slide or on cards on the tables. They still
          sign in with their email as usual. It works until the Game ends.
        </p>
        <p id="from-home">
          <strong>Someone joining from home?</strong> Send them the Game's link: they can follow along from wherever they
          are, with every Gift, who holds it and the 💬 Chat. If they'd like to play too, have them send their gift ahead
          and ask someone in the room to play for them: on their turn, that friend opens or steals for them, and you record
          it as usual. Add "(from home)" to their name, with ✏️ beside it, so everyone knows who's playing from afar.
        </p>
        <p>
          <strong>Recruit a Co-host or two.</strong> In a big group, a Co-host at your side can type in what each Gift is
          while you call the next name, and keep an eye on the Chat. Open 🛡 Co-hosts from your console, find them by name
          and switch them on. A Co-host can do everything you can at the party, from their own phone or laptop. See{" "}
          <a href="#your-team">Your team on the day</a> for who does what.
        </p>
        <p>
          <strong>Dress it up.</strong> In the Game's Settings, pick one of the <strong>Ready-made looks</strong>, from a
          cozy fireside to retro '80s neon: one tap sets the background on every phone and the big screen, and colors to
          match. Or use your own logo, background photo and colors, and add a <strong>tagline</strong> under the Game's name
          ("Ugly sweaters encouraged"), shown on the big screen and every phone. Run parties for the same office or club every year?
          Create an Organization from your home screen, give it its look once, and every Game you run for it wears it.
        </p>
      </section>

      <section className="card">
        <h3>📺 The room</h3>
        <p>
          <strong>Plan on a laptop.</strong> The usual setup is one laptop with the TV plugged in: the Host console on the
          laptop's own screen, where you run the Game, and the scoreboard on the TV (open it from the console, drag that
          window onto the TV and make it full screen). The console shows everyone and every Gift at once, which a phone
          can't. A phone works for a Co-host helping out, and for a Host who's run a Game or two.
        </p>
        <p>
          Put the scoreboard on a TV or projector the whole room can see. It's the flight board: who's up, who's on deck,
          every Gift, who holds it and how many Steals it has left. The quiet ones can plan their move without shouting
          across the room.
        </p>
        <p>
          Switch what it shows from your console: the Gifts, the rules (handy while people find their seats), a big QR
          code for joining, or a catalog of every Gift with its Photo. Until you start the Game it shows the big QR code,
          so guests can join as they arrive, with a count of who's in; when you start, it switches to the Gifts by itself.
        </p>
        <div className="tip">
          <strong>Tip: fit it to the screen.</strong> On the computer driving the TV, press <kbd>F11</kbd> for full
          screen (<kbd>Ctrl</kbd> <kbd>⌘</kbd> <kbd>F</kbd> on a Mac). If the words are too small to read from the back,
          or too big to fit, use <strong>A−</strong> and <strong>A+</strong> in the scoreboard's corner, which this screen
          remembers. Or zoom the whole page: <kbd>Ctrl</kbd> and <kbd>+</kbd> makes everything bigger, <kbd>Ctrl</kbd> and{" "}
          <kbd>−</kbd> smaller, and <kbd>Ctrl</kbd> and <kbd>0</kbd> puts it back (<kbd>⌘</kbd> instead of{" "}
          <kbd>Ctrl</kbd> on a Mac).
        </div>
        <p id="internet">
          <strong>📶 Internet you can count on.</strong> Every Open and Steal is saved over the internet, so the laptop
          running the Game needs a steady connection the whole time. Use the venue's Wi-Fi if it's reliable, and test it
          in the room beforehand. A phone hotspot works, but it's the weak spot: it can switch itself off when the phone
          sleeps, takes a call or wanders off in a pocket. If the connection drops, a red bar across the top of your
          console says so, and changes made then won't be saved. Fix the connection, and make the change again if the bar
          said it didn't take. A Co-host on a different connection (their phone's own data) is a good backup.
        </p>
        <div className="tip">
          <strong>Tip:</strong> when someone opens something small or detailed, a gift card or a book, ask them to post a
          Photo from their phone. It's on the big screen in seconds, and nobody at the back has to ask "what is that?"
        </div>
      </section>

      <section className="card" id="keeping-it-moving">
        <h3>⏱ Keeping it moving</h3>
        <p>
          The classic game calls one Player at a time, and the whole room watches every Pick. That's perfect for a dozen
          people. With 30 or more, it takes longer than most people expect, and the people waiting near the end lose
          interest.
        </p>
        <p>
          <strong>Do the math before the party.</strong> Even with a one-minute timer, a turn takes about a minute and a
          half once you count walking up, unwrapping, and typing in the Gift. Then add the Steals: each one gives someone
          else a turn, and a Player who just lost a Gift they loved often takes a while to choose. One at a time, plan on:
        </p>
        <ul className="pacing-math">
          <li>
            <strong>20 Players:</strong> about 30 minutes, plus Steals
          </li>
          <li>
            <strong>50 Players:</strong> about 75 minutes, plus Steals
          </li>
        </ul>
        <p>
          At our first big party, 51 Players and 48 Steals took 81 minutes, one Player at a time with the one-minute
          timer. With 2 or 3 at once, it could have wrapped up in under an hour.
        </p>
        <p>
          <strong>Several Players at once.</strong> Set "Players taking a turn at once" to 2 or 3. While one Player is
          unwrapping and the room is reacting, the next one is already choosing. Everyone still gets exactly one turn;
          there's just less waiting between them. The scoreboard shows everyone who's up, and who's On Deck next.
        </p>
        <p>
          <strong>Start with one, then speed up.</strong> For the first two or three turns, call one Player at a time so
          the room sees how it works. Then go to 2 or 3 in ⚙ Settings: the next Player On Deck is called up straight away,
          with no need to stop the Game. To finish in about an hour, plan on 2 at once for 30 to 40 guests, and 3 for
          50 or more.
        </p>
        <p>
          <strong>The turn timer.</strong> In the middle turns, with lots of Gifts open, Players can stall while they
          decide what to steal. The timer counts down on the scoreboard (a minute by default), turns amber, then red. It's
          a friendly nudge, not a rule: nobody loses their turn when it runs out, and the Player keeps choosing until you
          move on. If you stop to explain the rules to someone, restart their timer. Set it to 0 if your crowd doesn't
          need it.
        </p>
      </section>

      <section className="card" id="your-team">
        <h3>👥 Your team on the day</h3>
        <p>
          With a big group, things happen faster than one person can follow, even someone who knows the app well. Share
          the jobs:
        </p>
        <ul>
          <li>
            <strong>The MC</strong> runs the room: calls names, reads out what was opened, keeps the energy up. Usually
            you.
          </li>
          <li>
            <strong>The keyboard</strong>: a Co-host at the laptop who records every Open and Steal. Make this a different
            person from the MC. Talking to the room and typing at the same time is when a Gift goes to the wrong person.
          </li>
          <li>
            <strong>A spotter</strong> watches the crowd, not the screen. Steals happen out in the room, and someone
            needs to catch each one and tell the keyboard, especially while they're still typing the last Gift. Even with
            one Player at a time, a spotter helps.
          </li>
        </ul>
        <p>
          <strong>Turns at once? Add a helper for each.</strong> With 2 or 3 Players up at once, plan on about one extra
          Co-host or spotter for each extra Player: someone to stand with that Player and call out what they chose.
        </p>
        <p>
          Make them Co-hosts in 🛡 Co-hosts on your console, so anyone can record a Pick from their own phone if the
          laptop gets busy. Mistakes happen when things get fast: Undo takes back the last Pick, and{" "}
          <strong>⇄ Swap holders</strong> fixes a Gift that went to the wrong person a few turns ago.
        </p>
      </section>

      <section className="card" id="check-in">
        <h3>✅ Check-in on the day</h3>
        <p>
          People with the best intentions forget the gift on the kitchen counter. So for a Game you send out ahead of time
          (choose <strong>Later: I'll send the link ahead</strong> when you create it), the day has two steps:
        </p>
        <ol>
          <li>
            <strong>Open check-in as people arrive</strong>, well before you start: say, when lunch begins at noon for a
            swap at 1:00. Everyone who signed up ahead gets one question on their phone, "Did you bring your gift today?",
            and answers <em>Yes, I'm playing</em> or <em>I forgot it, I'll watch</em>. Watching is welcome: they can still
            follow along and chat. Your console shows how many have checked in, and who hasn't, so you can check someone
            in yourself (they're here with their gift, or have no phone) or mark them as not playing. The big screen asks
            everyone to check in.
          </li>
          <li>
            <strong>Start the Game when the swap begins.</strong> Only those checked in are called, so nobody who left
            their gift at home takes one from someone else. Someone who checks in late joins the line.
          </li>
        </ol>
        <p>
          Don't leave opening check-in until you start: give people the time it takes to find their phones. For a swap
          everyone joins in the room (<strong>Right now: everyone's here</strong>), there's no check-in: signing up is
          checking in. Tick <strong>Let people sign themselves up on their phones</strong>, put the QR code on the big
          screen as people arrive, and your console counts the Players and lists who's watching, so you know when you're
          ready to start.
        </p>
      </section>

      <section className="card">
        <h3>🎁 Running the Game</h3>
        <p>
          Players are drawn at random, and the next one is shown On Deck so they can get ready. For each Player who's up,
          open a Gift (type what's inside; you can add details or fix a typo later) or make a Steal. Moving fast? Tap{" "}
          <strong>Name it later</strong>: the open is recorded at once as "Ann's gift", and you or a Co-host fill in what it
          is a moment later. Tapped the wrong thing? Undo takes back the last Pick. Found
          out a few turns later that a Gift went to the wrong person? <strong>⇄ Swap holders</strong>, beside the Gift,
          trades it with the Gift the right person was given instead, with no turns to replay.
        </p>
        <p>
          <strong>Someone's not there when they're called?</strong> Pick the button that fits:
        </p>
        <ul>
          <li>
            <strong>Skip</strong> if they've stepped out for a minute. They go back in the draw and are called again
            later.
          </li>
          <li>
            <strong>Gone home</strong> if they've left for the night before their turn. They're set aside and never
            drawn, so their name stops coming up. If it was a mistake, or they come back, tap <strong>Back</strong>
            beside their name and they rejoin the draw.
          </li>
          <li>
            <strong>Call next</strong> if they tell you they have to leave early. They go up next, ahead of the random
            draw, so they get their turn before they leave.
          </li>
        </ul>
        <p>
          Someone who already has a Gift stays in the Game. If they leave, the Gift goes home with them.
        </p>
        <p>
          <strong>"Have I been called yet?"</strong> Guests following on their phones can open the 👥 <strong>Players</strong>{" "}
          tab, which shows who's still to pick, who's been called, and who's holding what. Say so when you start, and you'll get fewer people
          coming up to ask.
        </p>
        <p>
          <strong>🎤 The pitch.</strong> The holder of a Gift can pitch it from their phone, like an ad: a bold tagline,
          a creative story to tempt someone into stealing a horrible gift (or every reason nobody should take one they
          love), and a photo. When it's stolen, the new holder adds their own part, so the story builds through the
          night. The holder can tap <strong>Pitch it again</strong> to send their ad back to the top of the Chat, every 5
          minutes at most so nobody bombards it. You or a Co-host can pitch for a guest without a phone. Read the best
          ones aloud; the big screen's catalog shows the newest part of each.
        </p>
        <p>
          <strong>The Steal limit.</strong> A Gift is Frozen by the Steal that reaches the limit, and the Player who made
          it keeps it. Frozen Gifts sink to the bottom of the scoreboard.
        </p>
        <p>
          <strong>No take-backs.</strong> If Ann steals from Bob, Bob can't steal that Gift straight back. He steals
          something else or opens a new Gift. The app won't allow it, so there's nothing to argue about.
        </p>
        <p>
          <strong>The Final Round.</strong> Once everyone holds a Gift, the first few Players called get one last chance
          to steal, since they had little to steal from when they went. You choose how many.
        </p>
      </section>

      <section className="card">
        <h3>📸 The party Chat</h3>
        <p>
          The Chat is the party's own social stream, on guests' phones and the big screen. Guests post a few words, a Photo or both,
          reply to each other's posts and react with friendly emoji: 👍 ❤️ 😂 🎉 🔥 😮, a ⛄ snowman and, of course, the leg
          lamp. Only friendly ones, to keep it in good spirits.
        </p>
        <p>
          <strong>Photos of the Gifts.</strong> A post can say which Gift it's about, and every Gift has its own{" "}
          <strong>📷 Add a photo</strong> button. Each Gift then shows its newest Photo, and a tap opens all of them: the
          Gift itself, the grin of the Player who opened it, or the frown that says "please steal this". Forgot to pick
          the Gift? The poster, you or a Co-host can attach it afterwards.
        </p>
        <p>
          <strong>Get the Chat going.</strong> When you open the Game, tell the room:{" "}
          <em>"Post a photo from your phone, and it goes up on the big screen."</em> Then post the first one yourself, a selfie
          with the Gift pile works. Once people see their own photo on the big screen, the rest follow. Guests browsing
          the Gifts see a little bubble on the 💬 Chat tab counting the new Posts, so nobody misses the fun.
        </p>
        <p>
          <strong>Sharing the fun.</strong> Anyone can tap <strong>Share</strong> on a Post to send it, Photo and all, to
          their own messages or social media. The link in it goes to Elephant Exchange's front page, never to your
          party, so sharing a funny moment doesn't let strangers follow along.
        </p>
        <p>
          <strong>You stay in charge.</strong> You and your Co-hosts have simple tools to keep the Chat, and the names
          people choose, right for your crowd, whether it's the office party or a room full of teenagers:
        </p>
        <ul>
          <li>
            <strong>Hide</strong> any Post (or a Post with all its replies). A hidden Post stays where you can show it
            again, or talk it over after the party. If one is too bad to keep at all, <strong>Delete it for good</strong>,
            Photo and all.
          </li>
          <li>
            <strong>Mute</strong> someone so they can't post for 15 minutes, an hour, or until you unmute them.
          </li>
          <li>
            <strong>Rename</strong> anyone and lock the name, so they can't change it back. Guests can change their own
            name until you lock it.
          </li>
          <li>
            Nobody can flood the Chat: a guest can make 3 Posts a minute, and pitch a Gift again every 5 minutes. You can
            change both in Settings.
          </li>
          <li>
            For a tough crowd, choose <strong>Approve names</strong>, or have each Post wait for your approval, or pause
            posting altogether. You can switch any of these at any time in Settings.
          </li>
        </ul>
        <p>After the party, download every Photo as a keepsake album. Photos are deleted 60 days after the Game.</p>
      </section>

      <section className="card">
        <h3>🗳️ The Worst Gift Vote</h3>
        <p>
          Every exchange has that one Gift: the singing fish, the creepy doll, the fruitcake. Instead of leaving its
          holder feeling stuck, make it a contest. After you end the Game, open the vote, and everyone votes from their
          phone for the worst Gift. Show the counts live on the big screen, hide them until the reveal, or let every Gift parade
          past as a reminder.
        </p>
        <p>When you close the vote, the big screen reveals the winner, the top five and a Photo of the winning Gift.</p>
        <p>
          Then switch the big screen to <strong>✨ Highlights</strong>: a slideshow of the night, made up as it goes from
          the Photos, the Posts that got the most laughs, the Pitch taglines and the most-stolen Gift. It keeps going
          as long as the party does.
        </p>
        <p>
          The highlights stay on everyone's phone too: <strong>✨ The night's highlights</strong> opens a page to scroll
          through, play as a slideshow, and share with a link, for the people who couldn't make it.
        </p>
        <div className="tip">
          <strong>Tip: the extra gifts.</strong> If you brought some of the optional extra gifts from{" "}
          <em>Before the party</em>, this is where they come in. Keep them aside, and genuinely good ones if you can, like chocolate or a gift card. The holders of the worst
          Gifts pick from them, so a loss becomes a win and the night ends on a laugh. Any left over can go to someone who
          forgot a gift, so they get to play too.
        </div>
      </section>

      <section className="card" aria-label="Every setting explained">
        <h3>⚙️ Every setting explained</h3>
        <p className="muted">The recommended value comes first. You can change any of them later in the Game's Settings.</p>
        <dl className="settings-explained">
          {SETTINGS_EXPLAINED.map(([key, label]) => (
            <div key={key}>
              <dt>
                {label} <span className="muted">(recommended: {RECOMMENDED_WORDS[key]})</span>
              </dt>
              <dd>{OPTION_HELP[key]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p>
        <Link to="/" className="button">
          Start a Game
        </Link>
      </p>
      <TipJar />
    </article>
  );
}
