// The rules the owner liked, on made-up sound. One test for each promise; the ones about the page are in page.spec.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Guide, centsBetween, listen, type Settings } from "../../src/engine.ts";

/** Settings of the test's own, so that where a setting starts may change. */
const SET: Settings = { thresholdDb: -20, commitS: 3, holdS: 20, returnS: 1, glideCentsPerS: 5, fadeS: 3, quietS: 6 };
const RATE = 48_000, N = 8192, STEP = 0.1;
let seed = 7;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823 - 1; };
/** Voices on one pitch, with overtones, in a room with a little noise. */
const voices = (hz: number, loud = 0.3) => Float32Array.from({ length: N }, (_, i) => 0.01 * random() + loud * [1, 0.7, 0.5, 0.3].reduce((s, a, k) => s + a * Math.sin(2 * Math.PI * hz * (k + 1) * i / RATE + k), 0));
const noise = (loud: number) => Float32Array.from({ length: N }, () => loud * random());
const heardIn = (sound: Float32Array) => listen(sound, RATE, undefined);
const QUIET = { hz: undefined, db: -70 }, on = (hz: number) => ({ hz, db: -10 });

const guide = (o: Partial<Settings> = {}) => { const g = new Guide({ ...SET, ...o }); g.lock(); return g; };
function run(g: Guide, seconds: number, heard: { hz: number | undefined; db: number }, each: () => void = () => {}) { for (let i = 0; i < Math.round(seconds / STEP); i++) { g.step(STEP, heard); each(); } }
const near = (got: number | undefined, want: number, cents = 3) => assert.ok(got !== undefined && Math.abs(centsBetween(want, got)) <= cents, `${got} Hz is not ${want} Hz`);
/** Seconds until something is so. */
function until(g: Guide, heard: { hz: number | undefined; db: number }, so: () => boolean): number { for (let t = 0; t < 120; t += STEP) { if (so()) return t; g.step(STEP, heard); } return Infinity; }

test("[J-1#1] The tone starts only after one clear pitch above the threshold for the start wait, and plays that pitch", () => {
  for (const hz of [75, 146.8, 220, 440]) for (const commitS of [2, 3, 8]) {
    const g = guide({ commitS }), chant = heardIn(voices(hz));
    run(g, 5, heardIn(noise(0.5)));
    const took = until(g, chant, () => g.phase === "sounding");
    assert.ok(took >= commitS - 0.15 && took <= commitS + 1, `${hz} Hz started after ${took} s, not ${commitS}`);
    near(g.hz, hz);
  }
  const never = (name: string, next: (i: number) => { hz: number | undefined; db: number }) => { const g = guide(); for (let i = 0; i < 600; i++) { g.step(STEP, next(i)); assert.equal(g.phase, "listening", name); } };
  const faint = heardIn(voices(220, 0.03)), loud = heardIn(noise(0.8)), a = heardIn(voices(220)), b = heardIn(voices(262));
  assert.ok(faint.db < SET.thresholdDb && loud.db > SET.thresholdDb);
  never("a chant under the threshold", () => faint);
  never("loud noise with no pitch", () => loud);
  never("a pitch that changes every 2 seconds", (i) => i % 40 < 20 ? a : b);
});

test("[J-1#2] The tone moves only after a new pitch has been held for the wait, and no faster than the set speed", () => {
  for (const [holdS, glideCentsPerS] of [[20, 5], [6, 12]] as const) for (const cents of [30, -100, 700]) {
    const g = guide({ holdS, glideCentsPerS }), now = 220 * 2 ** (cents / 1200);
    run(g, 40, on(220)); near(g.hz, 220, 0.1);
    const waited = until(g, on(now), () => Math.abs(centsBetween(220, g.hz!)) > 0.01);
    assert.ok(waited >= holdS - 0.15 && waited <= holdS + 1, `${cents} cents: moved after ${waited} s, not ${holdS}`);
    let was = g.hz!, most = 0;
    run(g, 160, on(now), () => { most = Math.max(most, Math.abs(centsBetween(was, g.hz!)) / STEP); was = g.hz!; });
    assert.ok(most <= glideCentsPerS + 0.001 && most > glideCentsPerS * 0.9, `${most} cents a second`);
    near(g.hz, now, 0.5);
  }
  const g = guide(); run(g, 40, on(220));
  for (let i = 0; i < 6; i++) { run(g, 15, on(247)); near(g.hz, 220, 0.1); run(g, 15, on(220)); near(g.hz, 220, 0.1); }
});

test("[J-1#4] The tone always fades in from silence and out to silence, over the fade time", () => {
  for (const fadeS of [1, 3, 10]) for (const end of ["quiet", "unlock"] as const) {
    const g = guide({ fadeS }), levels: number[] = [0], see = () => levels.push(g.level);
    until(g, on(220), () => g.phase === "sounding"); assert.equal(g.level, 0);
    for (let t = 0; t < 30; t += STEP) { g.step(STEP, on(220)); see(); }
    const rise = levels.filter((l) => l > 0 && l < 1).length * STEP;
    assert.equal(g.level, 1); assert.ok(Math.abs(rise - fadeS) <= 0.25, `faded in over ${rise} s, not ${fadeS}`);
    const from = levels.length;
    if (end === "unlock") g.unlock();
    for (let t = 0; t < 30; t += STEP) { g.step(STEP, QUIET); see(); }
    const fall = levels.slice(from).filter((l) => l > 0 && l < 1).length * STEP;
    assert.equal(g.level, 0); assert.ok(Math.abs(fall - fadeS) <= 0.25, `faded out over ${fall} s, not ${fadeS}`);
    for (let i = 1; i < levels.length; i++) assert.ok(Math.abs(levels[i]! - levels[i - 1]!) <= STEP / fadeS + 1e-9, "the level jumped");
  }
});

test("[J-1#6] The tone fades out when the room is quiet, or has no clear pitch, for the set time, and not before", () => {
  const unclear = heardIn(noise(0.8)), faint = heardIn(voices(220, 0.03));
  assert.ok(unclear.db > SET.thresholdDb && unclear.hz === undefined && faint.db < SET.thresholdDb && faint.hz !== undefined);
  for (const quietS of [2, 6]) for (const [name, room] of [["quiet", QUIET], ["no clear pitch", unclear], ["a chant under the threshold", faint]] as const) {
    const g = guide({ quietS }); run(g, 10, on(220));
    for (let i = 0; i < 5; i++) { run(g, quietS - 0.5, room); assert.equal(g.phase, "sounding", `${name}: a breath stopped it`); run(g, 1, on(220)); }
    const took = until(g, room, () => g.phase === "fading");
    assert.ok(Math.abs(took - quietS) <= 0.15, `${name}: faded after ${took} s, not ${quietS}`);
    run(g, SET.fadeS + 0.2, room); assert.deepEqual([g.level, g.phase], [0, "listening"]);
  }
});

test("[J-1#7] Voices that hold a pitch for the return wait stop a fade out: the tone rises from where it was and moves at its speed", () => {
  for (const returnS of [1, 3]) for (const cents of [0, 300]) {
    const g = guide({ fadeS: 20, holdS: 60, returnS }), now = 220 * 2 ** (cents / 1200); run(g, 80, on(220));
    until(g, QUIET, () => g.phase === "fading"); run(g, 2, QUIET);
    // A cough, or a voice shorter than the wait, does not stop it.
    run(g, returnS - 0.5, on(now)); run(g, 0.5, QUIET); assert.equal(g.phase, "fading");
    let level = g.level, hz = g.hz!, lowest = 1;
    const took = until(g, on(now), () => { lowest = Math.min(lowest, g.level); return g.phase === "sounding"; });
    assert.ok(took >= returnS - 0.15 && took <= returnS + 0.6, `it came back after ${took} s, not ${returnS}`);
    assert.ok(lowest > 0.2, "it went to silence first");
    level = g.level;
    run(g, 80, on(now), () => {
      assert.ok(g.level >= level && g.level - level <= STEP / 20 + 1e-9, "the level fell or jumped");
      assert.ok(Math.abs(centsBetween(hz, g.hz!)) <= SET.glideCentsPerS * STEP + 1e-6, "the pitch jumped");
      level = g.level; hz = g.hz!;
    });
    assert.equal(g.level, 1); near(g.hz, now, 0.5);
  }
  // Nothing stops the fade after unlocking, also when someone locks it again meanwhile.
  for (const again of [false, true]) {
    const g = guide({ fadeS: 10 }); run(g, 20, on(220)); g.unlock(); run(g, 1, on(220)); if (again) g.lock();
    let level = g.level;
    while (g.level > 0) { g.step(STEP, on(220)); assert.ok(g.level < level, "the fade was interrupted"); level = g.level; }
    assert.equal(g.phase, again ? "listening" : "dormant");
  }
});
