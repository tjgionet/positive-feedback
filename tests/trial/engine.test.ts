// The trial's rules on made-up sound. These are not the product's locked promises: those are written once the owner likes a version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, Guide, centsBetween, listen, pitchOf, type Settings } from "../../src/engine.ts";

const RATE = 48_000, N = 8192;
const mix = (...parts: ((t: number, i: number) => number)[]) => Float32Array.from({ length: N }, (_, i) => parts.reduce((s, p) => s + p(i / RATE, i), 0));
const voice = (hz: number, loud = 0.1) => (t: number) => loud * [1, 0.7, 0.5, 0.3, 0.2].reduce((s, a, k) => s + a * Math.sin(2 * Math.PI * hz * (k + 1) * t + k), 0);
const pure = (hz: number, loud: number) => (t: number) => loud * Math.sin(2 * Math.PI * hz * t + 0.4);
let seed = 7;
const noise = (loud: number) => () => { seed = (seed * 16807) % 2147483647; return loud * (seed / 1073741823 - 1); };
const near = (got: number | undefined, want: number, cents = 5) => assert.ok(got !== undefined && Math.abs(centsBetween(want, got)) <= cents, `${got} is not ${want}`);

test("the pitch of voices is found from 70 to 600 Hz, with noise in the room, and noise alone has none", () => {
  for (const hz of [70, 98, 146.8, 220, 422, 600]) { near(pitchOf(mix(voice(hz), noise(0.05)), RATE), hz); near(pitchOf(mix(pure(hz, 0.3)), RATE), hz); }
  assert.equal(pitchOf(mix(noise(0.3)), RATE), undefined);
  assert.equal(pitchOf(new Float32Array(N), RATE), undefined);
});
test("told to ignore its own tone, it hears the voices under it, also at the same pitch, and quiet when they stop", () => {
  const own = pure(220, 0.6);
  near(listen(mix(own, voice(196)), RATE, "ignore", 220).hz, 196);
  near(listen(mix(own, voice(220)), RATE, "ignore", 220).hz, 220);
  assert.ok(listen(mix(own), RATE, "ignore", 220).db < -60);
  near(listen(mix(own, voice(196, 0.02)), RATE, "hear", 220).hz, 220);
});

const run = (g: Guide, seconds: number, hz: number | undefined, db = -20, each?: () => void) => { for (let i = 0; i < seconds * 10; i++) { g.step(0.1, { hz, db }); each?.(); } };
const guide = (o: Partial<Settings> = {}) => { const g = new Guide({ ...DEFAULTS, ...o }); g.lock(); return g; };

test("it starts only after a steady pitch above the threshold, and fades in from silence to full", () => {
  const g = guide();
  run(g, 10, 220, -60); assert.equal(g.phase, "listening");
  run(g, 2.5, 220); assert.equal(g.level, 0);
  run(g, 1.5, 220); assert.equal(g.phase, "sounding"); assert.ok(g.level > 0 && g.level < 1);
  run(g, 3, 220); assert.equal(g.level, 1); near(g.hz, 220, 1);
});
test("it follows a new pitch only after the wait, never faster than the glide, and its output stays full", () => {
  const g = guide(); run(g, 40, 220);
  run(g, 15, 233.08); near(g.hz, 220, 1);
  let before = g.hz!, most = 0;
  run(g, 60, 233.08, -20, () => { most = Math.max(most, Math.abs(centsBetween(before, g.hz!))); before = g.hz!; assert.equal(g.level, 1); });
  near(g.hz, 233.08, 2); assert.ok(most <= DEFAULTS.glideCentsPerS * 0.1 + 1e-6);
});
test("a breath does not stop it; a quiet room fades it out, and it starts again only from a new steady pitch", () => {
  const g = guide(); run(g, 10, 220);
  run(g, 2, undefined, -70); assert.equal(g.phase, "sounding");
  run(g, 1, 220); run(g, 6.2, undefined, -70); assert.equal(g.phase, "fading");
  run(g, 3.2, undefined, -70); assert.deepEqual([g.phase, g.level, g.hz], ["listening", 0, undefined]);
  run(g, 7, 196); near(g.hz, 196, 1); assert.equal(g.level, 1);
});
test("unlocking fades it out to silence, then nothing brings it back", () => {
  const g = guide(); run(g, 10, 220); g.unlock();
  g.step(0.1, { hz: 220, db: -20 }); assert.ok(g.level > 0.9);
  run(g, 3.2, 220); assert.deepEqual([g.phase, g.level], ["dormant", 0]);
  run(g, 20, 220); assert.equal(g.phase, "dormant");
});
test("a loud room with no clear pitch keeps the tone or fades it, as chosen", () => {
  const a = guide({ unclear: "hold" }); run(a, 10, 220); run(a, 30, undefined); assert.equal(a.phase, "sounding"); near(a.hz, 220, 1);
  const b = guide({ unclear: "fade" }); run(b, 10, 220); run(b, 6.2, undefined); assert.equal(b.phase, "fading");
});
