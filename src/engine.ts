// The guide's rules, with no browser in them: what pitch the voices hold, and what tone the guide plays.

export interface Settings {
  thresholdDb: number;
  /** Seconds a pitch must hold before the tone starts. */ commitS: number;
  /** Seconds a new pitch must hold before the tone follows it. */ holdS: number;
  /** Seconds a pitch must hold to stop a fade out. */ returnS: number;
  /** How fast the tone moves: 100 cents is a semitone. */ glideCentsPerS: number;
  fadeS: number;
  /** Seconds the room may be under the threshold, or without a clear pitch, before the tone fades out. */ quietS: number;
}
/** What the owner chose on the Pi on 2027-01-01. */
export const DEFAULTS: Settings = { thresholdDb: -56, commitS: 4.5, holdS: 11, returnS: 10, glideCentsPerS: 81, fadeS: 12, quietS: 6 };

export const centsBetween = (from: number, to: number) => 1200 * Math.log2(to / from);

export function levelDb(x: Float32Array): number {
  let sum = 0;
  for (const v of x) sum += v * v;
  return Math.max(-100, 10 * Math.log10(sum / x.length + 1e-12));
}

/** The sound without its part at exactly hz. A voice at the same pitch keeps its overtones, which a pure tone has none of. */
export function withoutTone(x: Float32Array, rate: number, hz: number): Float32Array {
  const w = 2 * Math.PI * hz / rate;
  let cc = 0, ss = 0, cs = 0, xc = 0, xs = 0;
  for (let i = 0; i < x.length; i++) {
    const c = Math.cos(w * i), s = Math.sin(w * i), v = x[i]!;
    cc += c * c; ss += s * s; cs += c * s; xc += v * c; xs += v * s;
  }
  const det = cc * ss - cs * cs;
  if (det < 1e-6) return x;
  const a = (xc * ss - xs * cs) / det, b = (xs * cc - xc * cs) / det;
  return x.map((v, i) => v - a * Math.cos(w * i) - b * Math.sin(w * i));
}

const LOWEST = 60, HIGHEST = 1000, CLEAR = 0.8;

/** How alike the sound is to itself, lag samples later: 1 is the same. */
function likeness(x: Float32Array, lag: number): number {
  let both = 0, power = 0;
  for (let i = 0; i + lag < x.length; i++) { const a = x[i]!, b = x[i + lag]!; both += a * b; power += a * a + b * b; }
  return power < 1e-9 ? 0 : 2 * both / power;
}

/** The pitch of the sound in Hz, or undefined when it has no clear one. */
export function pitchOf(x: Float32Array, rate: number): number | undefined {
  // First a rough search on fewer samples, then an exact one around what it found.
  const every = Math.max(1, Math.floor(rate / 11_000)), n = Math.floor(x.length / every), low = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < every; k++) s += x[i * every + k]!; low[i] = s / every; }
  const first = Math.floor(rate / every / HIGHEST), last = Math.ceil(rate / every / LOWEST), like: number[] = [];
  for (let lag = 0; lag <= last + 1; lag++) like.push(likeness(low, lag));
  let at = like.findIndex((v) => v < 0);
  if (at < 0) return undefined;
  const peaks: number[] = [];
  for (at = Math.max(at, first, 1); at <= last; at++) if (like[at]! > 0 && like[at]! >= like[at - 1]! && like[at]! > like[at + 1]!) peaks.push(at);
  const best = Math.max(...peaks.map((p) => like[p]!));
  if (peaks.length === 0 || best < CLEAR) return undefined;
  const rough = peaks.find((p) => like[p]! >= best * 0.93)! * every;
  let top = rough, value = -1;
  for (let lag = Math.max(1, rough - every); lag <= rough + every; lag++) { const v = likeness(x, lag); if (v > value) { value = v; top = lag; } }
  const l = likeness(x, top - 1), r = likeness(x, top + 1), bend = l - 2 * value + r;
  return rate / (top + (bend === 0 ? 0 : 0.5 * (l - r) / bend));
}

export interface Heard { hz: number | undefined; db: number }
/** A speaker adds faint overtones to the tone. What is this far under the tone, as the microphone hears it, is the speaker and not voices. */
const SPEAKER_DB = -28;
/** What the voices do: the sound without the tone the guide is playing. */
export function listen(x: Float32Array, rate: number, playing: number | undefined): Heard {
  const room = playing !== undefined ? withoutTone(x, rate, playing) : x;
  const db = levelDb(room), speaker = playing !== undefined && db < levelDb(x) + SPEAKER_DB;
  return { hz: speaker ? undefined : pitchOf(room, rate), db };
}

export type Phase = "dormant" | "listening" | "sounding" | "fading";

/** The guide: step() is called several times a second with what was heard. hz and level are what to play. */
export class Guide {
  phase: Phase = "dormant";
  hz: number | undefined;
  target: number | undefined;
  /** 0 is silence, 1 is full output. It moves only in a fade. */
  level = 0;
  /** The speaker is gone: silence. When it is back, the tone fades in from nothing. */
  silenced = false;
  private locked = false;
  /** The fade out that unlocking began: voices do not stop it. */
  private leaving = false;
  private now = 0;
  private quiet = 0;
  private readings: { at: number; cents: number | undefined }[] = [];
  settings: Settings;
  constructor(settings: Settings) { this.settings = settings; }

  lock() { this.locked = true; if (this.phase === "dormant") { this.phase = "listening"; this.readings = []; } }
  unlock() { this.locked = false; this.leaving = this.level > 0; this.phase = this.level > 0 ? "fading" : "dormant"; if (this.level === 0) this.hz = this.target = undefined; }

  /**
   * The pitch the room has kept to for so many seconds, or undefined. share is how much of that time must have a clear pitch.
   * It must be there from the start of that time, not only for most of it. A few cents are tuning, not a new pitch.
   */
  private steady(seconds: number, share: number): number | undefined {
    const since = this.now - seconds, first = this.readings[0];
    if (first === undefined || first.at > since + 0.25) return undefined;
    const all = this.readings.filter((r) => r.at >= since), clear = all.flatMap((r) => r.cents ?? []).sort((a, b) => a - b);
    if (clear.length < all.length * share) return undefined;
    const middle = clear[Math.floor(clear.length / 2)]!;
    if (clear.filter((c) => Math.abs(c - middle) <= 50).length < clear.length * 0.85) return undefined;
    const around = this.readings.filter((r) => Math.abs(r.at - since) <= 0.5), start = around.flatMap((r) => r.cents ?? []).sort((a, b) => a - b);
    if (start.length <= around.length / 2) return undefined;
    const move = this.target === undefined ? 100 : Math.abs(middle - 1200 * Math.log2(this.target));
    return Math.abs(start[Math.floor(start.length / 2)]! - middle) <= Math.min(50, Math.max(10, move / 2)) ? 2 ** (middle / 1200) : undefined;
  }

  step(seconds: number, heard: Heard) {
    const s = this.settings, fade = seconds / Math.max(s.fadeS, 0.05), loud = heard.db >= s.thresholdDb;
    this.now += seconds;
    if (this.silenced) this.level = 0;
    this.readings.push({ at: this.now, cents: loud && heard.hz !== undefined ? 1200 * Math.log2(heard.hz) : undefined });
    const keep = this.now - Math.max(s.holdS, s.commitS, s.returnS) - 1;
    while (this.readings[0]!.at < keep) this.readings.shift();

    if (this.phase === "listening") {
      const hz = this.steady(s.commitS, 0.9);
      if (hz !== undefined && loud) { this.hz = this.target = hz; this.quiet = 0; this.phase = "sounding"; }
    } else if (this.phase === "sounding") {
      if (!this.silenced) this.level = Math.min(1, this.level + fade);
      this.quiet = !loud || heard.hz === undefined ? this.quiet + seconds : 0;
      if (this.quiet >= s.quietS) { this.phase = "fading"; return; }
      this.target = this.steady(s.holdS, 0.7) ?? this.target;
      const off = centsBetween(this.hz!, this.target!), most = s.glideCentsPerS * seconds;
      this.hz = this.hz! * 2 ** (Math.max(-most, Math.min(most, off)) / 1200);
    } else if (this.phase === "fading") {
      const back = this.leaving ? undefined : this.steady(s.returnS, 0.9);
      if (back !== undefined && loud) {
        // Only the wait is skipped: the tone still moves at its speed. What was sung before the fade is forgotten, or it could pull the tone back.
        this.target = back; this.quiet = 0; this.phase = "sounding"; this.readings = this.readings.filter((r) => r.at >= this.now - s.returnS);
        return;
      }
      this.level = Math.max(0, this.level - fade);
      if (this.level === 0) { this.hz = this.target = undefined; this.readings = []; this.leaving = false; this.phase = this.locked ? "listening" : "dormant"; }
    }
  }
}
