/**
 * For telling a person trying the demo from a script or a bot (the server's signals.ts): counts of taps, mouse
 * movement, keys and scrolls, how many taps came quicker than a person could read, the seconds the page was on
 * screen, and whether the browser says it's driven by WebDriver. Never what was typed, tapped or where.
 *
 * The page listens from the start (so the tap that opened the demo counts), and reports only once the app knows
 * this browser is a demo visitor (reportSignals). Only the top page listens: the demo's framed phones don't.
 */

/** A tap this soon after the one before is a script's pace (QUICK_TAP_MS on the server). */
const QUICK_TAP_MS = 250;
/** Mouse movement is sampled: at most one count this often. */
const MOVE_SAMPLE_MS = 50;
const SCROLL_SAMPLE_MS = 200;
/** How often to report, when there's something new. */
const REPORT_EVERY_MS = 20_000;

export interface SignalReport {
  webdriver: boolean;
  taps: number;
  mouseTaps: number;
  moves: number;
  keys: number;
  scrolls: number;
  quickTaps: number;
  seconds: number;
}

type Counts = Omit<SignalReport, "webdriver" | "seconds">;
const zero = (): Counts => ({ taps: 0, mouseTaps: 0, moves: 0, keys: 0, scrolls: 0, quickTaps: 0 });

let counts = zero();
let lastTap = -Infinity;
let lastMove = -Infinity;
let lastScroll = -Infinity;
let shownMs = 0;
let shownSince: number | null = null;
let watching = false;
let sent = false;
let send: ((report: SignalReport) => void) | null = null;

/** Starts counting, once. */
export function watchSignals(win: Window = window) {
  if (watching) return;
  watching = true;
  const doc = win.document;
  const clock = () => win.performance.now();
  if (doc.visibilityState === "visible") shownSince = clock();
  const opts = { capture: true, passive: true } as const;
  win.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.isTrusted) return;
      counts.taps++;
      if (e.pointerType === "mouse") counts.mouseTaps++;
      if (e.timeStamp - lastTap < QUICK_TAP_MS) counts.quickTaps++;
      lastTap = e.timeStamp;
    },
    opts,
  );
  win.addEventListener(
    "pointermove",
    (e) => {
      if (!e.isTrusted || e.pointerType !== "mouse" || e.timeStamp - lastMove < MOVE_SAMPLE_MS) return;
      counts.moves++;
      lastMove = e.timeStamp;
    },
    opts,
  );
  win.addEventListener("keydown", (e) => e.isTrusted && counts.keys++, opts);
  const scrolled = (e: Event) => {
    if (!e.isTrusted || e.timeStamp - lastScroll < SCROLL_SAMPLE_MS) return;
    counts.scrolls++;
    lastScroll = e.timeStamp;
  };
  // A person's scrolling only: the page scrolls itself too (the guided tour does), and those scroll events look real.
  win.addEventListener("wheel", scrolled, opts);
  win.addEventListener("touchmove", scrolled, opts);
  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "visible") shownSince ??= clock();
    else {
      stopClock(clock());
      flush();
    }
  });
  win.addEventListener("pagehide", () => {
    stopClock(clock());
    flush();
  });
  win.setInterval(() => {
    if (shownSince !== null) {
      const at = clock();
      stopClock(at);
      shownSince = at;
    }
    flush();
  }, REPORT_EVERY_MS);
}

function stopClock(at: number) {
  if (shownSince !== null) shownMs += at - shownSince;
  shownSince = null;
}

/** This browser is a demo visitor: report what's been counted (now, then as more comes). */
export function reportSignals(sender: (report: SignalReport) => void) {
  if (send) return;
  send = sender;
  flush();
}

function flush() {
  if (!send || !watching) return;
  const seconds = Math.floor(shownMs / 1000);
  const fresh = Object.values(counts).some((n) => n > 0) || seconds > 0;
  // The first report goes even with nothing new: it's what says the page ran at all, and whether WebDriver drives it.
  if (!fresh && sent) return;
  shownMs -= seconds * 1000;
  send({ webdriver: navigator.webdriver === true, ...counts, seconds });
  counts = zero();
  sent = true;
}
