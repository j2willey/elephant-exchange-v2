/**
 * Soft chimes for the big screen, made on the spot with the Web Audio API: no sound files. Each does nothing where
 * there's no Web Audio (an older browser, or tests), and never throws. Browsers start sound only after a tap or
 * click, so `unlock` is called from the Sound button's click.
 */

type Wave = "sine" | "triangle";

let context: AudioContext | null = null;

function audio(): AudioContext | null {
  const Context =
    (globalThis as { AudioContext?: typeof AudioContext }).AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (typeof Context !== "function") return null;
  try {
    context ??= new Context();
    if (context.state === "suspended") void context.resume().catch(() => {});
    return context;
  } catch {
    return null;
  }
}

/** Makes (or wakes) the audio, from a tap or click: whether there's any sound to be had. */
export function unlock(): boolean {
  return audio() !== null;
}

/** One note: a quick, soft rise, then a long gentle fade, like a struck bell. Times in seconds from now. */
function note(frequency: number, at: number, length: number, { wave = "sine" as Wave, volume = 0.18 } = {}) {
  const ctx = audio();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + length + 0.05);
  } catch {
    // A chime that can't play is simply not heard.
  }
}

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const GSHARP5 = 830.61;
const B5 = 987.77;
const C6 = 1046.5;
const E6 = 1318.51;
const A4 = 440;

/** Sound just turned on: one short, quiet note. */
export function playConfirm() {
  note(E5, 0, 0.35, { volume: 0.12 });
}

/** The next Player is up: a cheerful two-note rise. */
export function playTurn() {
  note(C5, 0, 0.45, { wave: "triangle" });
  note(E5, 0.16, 0.7, { wave: "triangle" });
}

/** A Gift just Frozen: a quick, icy sparkle up the chord. */
export function playFrozen() {
  [E5, GSHARP5, B5, E6].forEach((f, i) => note(f, i * 0.08, 0.5, { volume: 0.12 }));
}

/** A Player's time ran out: one warm, soft bell, never an alarm. */
export function playTimesUp() {
  note(A4, 0, 1.4, { volume: 0.14 });
}

/** The Worst Gift Vote revealed: a short fanfare. */
export function playReveal() {
  [C5, E5, G5].forEach((f, i) => note(f, i * 0.14, 0.35, { wave: "triangle" }));
  note(C6, 0.42, 1.0, { wave: "triangle" });
}
