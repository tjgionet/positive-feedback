// The page in a real browser, in a made-up room: its microphone hears the voices the test sings and what the page itself plays.
import { expect, test, type Page } from "@playwright/test";

interface Room { voice(hz: number, loud: number): void; peak(): number; listening(): boolean; asked: number }
const room = (page: Page) => ({
  sing: (hz: number, loud = 0.3) => page.evaluate(([h, l]) => (window as unknown as { room: Room }).room.voice(h!, l!), [hz, loud]),
  silence: () => page.evaluate(() => (window as unknown as { room: Room }).room.voice(0, 0)),
  /** The loudest the page's own sound has been in the last sixth of a second: 1 is full output. */
  peak: () => page.evaluate(() => (window as unknown as { room: Room }).room.peak()),
  listening: () => page.evaluate(() => (window as unknown as { room: Room }).room.listening()),
  asked: () => page.evaluate(() => (window as unknown as { room: Room }).room.asked),
});
async function enter(page: Page, saved: Record<string, number>) {
  await page.addInitScript((settings) => {
    if (localStorage.getItem("resonance-guide") === null) localStorage.setItem("resonance-guide", JSON.stringify(settings));
    const connect = AudioNode.prototype.connect as (...a: unknown[]) => AudioNode, Context = AudioContext;
    let air: { context: AudioContext; mix: GainNode; out: AnalyserNode; tones: OscillatorNode[]; loud: GainNode } | undefined, tracks: MediaStreamTrack[] = [], sung = [0, 0];
    const enterAir = () => {
      if (air) return air;
      const context = new Context(), mix = context.createGain(), out = context.createAnalyser(), loud = context.createGain();
      out.fftSize = 8192; loud.gain.value = 0; connect.call(loud, mix);
      const tones = [1, 2, 3].map((k) => { const o = context.createOscillator(), g = context.createGain(); g.gain.value = 1 / k; connect.call(o, g); connect.call(g, loud); o.start(); return o; });
      return air = { context, mix, out, tones, loud };
    };
    const voice = (hz: number, l: number) => { sung = [hz, l]; if (!air) return; air.loud.gain.value = l; if (hz > 0) air.tones.forEach((o, k) => { o.frequency.value = hz * (k + 1); }); };
    AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
      const to = a[0];
      if (to instanceof AudioDestinationNode) {
        const tap = (this.context as AudioContext).createMediaStreamDestination(), { context, mix, out } = enterAir(), half = context.createGain(), speaker = context.createWaveShaper();
        // A speaker is not perfect: it adds an overtone of a fiftieth of the tone.
        speaker.curve = Float32Array.from({ length: 4097 }, (_, i) => { const x = i / 2048 - 1; return x + 0.02 * (2 * x * x - 1); });
        connect.call(this, tap);
        const back = context.createMediaStreamSource(tap.stream); half.gain.value = 0.5;
        connect.call(back, out); connect.call(back, speaker); connect.call(speaker, half); connect.call(half, mix);
      }
      return connect.apply(this, a);
    } as typeof AudioNode.prototype.connect;
    const seen = { voice, asked: 0, listening: () => tracks.some((t) => t.readyState === "live"), peak: () => { if (!air) return 0; const x = new Float32Array(8192); air.out.getFloatTimeDomainData(x); return x.reduce((m, v) => Math.max(m, Math.abs(v)), 0); } };
    navigator.mediaDevices.getUserMedia = async () => {
      seen.asked++;
      const { context, mix } = enterAir(), mic = context.createMediaStreamDestination();
      await context.resume(); connect.call(mix, mic); voice(sung[0]!, sung[1]!); tracks.push(...mic.stream.getTracks());
      return mic.stream;
    };
    (window as unknown as { room: unknown }).room = seen;
  }, saved);
  await page.goto("/");
  return room(page);
}
const phase = (page: Page, text: string) => expect(page.locator("#phase")).toHaveText(text, { timeout: 15_000 });
const lock = (page: Page) => page.getByRole("button", { name: "Lock", exact: true }).click();
const playing = async (page: Page) => Number(await page.locator("#playing").textContent());
const cents = (from: number, to: number) => 1200 * Math.log2(to / from);
const set = (page: Page, name: string, value: number) => page.locator(`[data-setting="${name}"]`).fill(String(value));
const QUICK = { thresholdDb: -30, commitS: 1, holdS: 2, returnS: 1, glideCentsPerS: 100, fadeS: 0.5, quietS: 1.5 };

test("[J-1#3] The guide takes its own tone out of what it hears: only voices move it or keep it going", async ({ page }) => {
  const r = await enter(page, { ...QUICK, thresholdDb: -50 });
  await r.sing(196); await lock(page); await phase(page, "Holding the tone");
  await expect.poll(r.peak).toBeGreaterThan(0.9);
  // Its own tone is now the loudest thing in the room, and the voices go elsewhere: it follows them.
  await r.sing(207.65, 0.1);
  await expect.poll(async () => Math.abs(cents(207.65, await playing(page))), { timeout: 15_000 }).toBeLessThan(5);
  await expect(page.locator("#heard")).toHaveText(/^20[78]\.\d Hz$/);
  // The voices stop. Only its own tone is left in the room, well over the threshold, and that does not keep it going.
  await r.silence();
  await phase(page, "Fading out"); await phase(page, "Listening for a steady pitch");
  await expect.poll(r.peak).toBeLessThan(0.001);
});

test("[J-1#5] Outside a fade the tone plays at full output, and nothing in the page sets its volume", async ({ page }) => {
  const r = await enter(page, { ...QUICK, quietS: 20 });
  await r.sing(196); await lock(page); await phase(page, "Holding the tone");
  await expect.poll(r.peak).toBeGreaterThan(0.98);
  for (const loud of [0.1, 0.6, 0.3]) for (const hz of [196, 220]) {
    await r.sing(hz, loud); await page.waitForTimeout(250);
    const peak = await r.peak(); expect(peak).toBeGreaterThan(0.98); expect(peak).toBeLessThan(1.02);
  }
  await expect(page.locator("#output")).toHaveText("100%");
  // Every control at both of its ends, and the tone is as loud as it was. The threshold's upper end would end the tone.
  const names = await page.locator("[data-setting]").evaluateAll((all) => all.map((c) => (c as HTMLElement).dataset["setting"]!));
  expect(names.sort()).toEqual(["commitS", "fadeS", "glideCentsPerS", "holdS", "quietS", "returnS", "thresholdDb"]);
  await expect(page.locator("input, select")).toHaveCount(names.length + 1);
  for (const name of names.filter((n) => n !== "thresholdDb" && n !== "quietS")) for (const end of ["min", "max"]) {
    await set(page, name, Number(await page.locator(`[data-setting="${name}"]`).getAttribute(end))); await page.waitForTimeout(250);
    expect(await r.peak(), `${name} at its ${end}`).toBeGreaterThan(0.98);
  }
  await expect(page.getByText(/volume/i)).toHaveCount(0);
});

test("[J-1#8] Unlocked, the guide is silent and its microphone is off, until someone locks it again", async ({ page }) => {
  const r = await enter(page, QUICK);
  const dormant = async () => { await phase(page, "Unlocked"); await expect.poll(r.listening).toBe(false); await page.waitForTimeout(1800); expect(await r.listening()).toBe(false); expect(await r.peak()).toBeLessThan(0.001); await phase(page, "Unlocked"); };
  await r.sing(196);
  await dormant(); expect(await r.asked()).toBe(0);
  // Unlocked while the tone plays.
  await lock(page); await phase(page, "Holding the tone"); expect(await r.listening()).toBe(true);
  await page.getByRole("button", { name: "Unlock" }).click(); await dormant();
  // Unlocked before any tone has started.
  await r.silence(); await lock(page); await phase(page, "Listening for a steady pitch"); expect(await r.listening()).toBe(true);
  await page.getByRole("button", { name: "Unlock" }).click(); await dormant();
  await r.sing(196); await lock(page); await phase(page, "Holding the tone");
});

test("[J-1#9] Every number can be changed in the page while the tone plays, takes effect, and is kept", async ({ page }) => {
  const r = await enter(page, { ...QUICK, holdS: 60, quietS: 20, glideCentsPerS: 1 });
  await r.sing(196); await lock(page); await phase(page, "Holding the tone"); await expect.poll(r.peak).toBeGreaterThan(0.98);
  // The wait before following, then the speed.
  await r.sing(220); await page.waitForTimeout(3000); expect(Math.abs(cents(196, await playing(page)))).toBeLessThan(1);
  await set(page, "holdS", 2); await expect.poll(() => playing(page)).toBeGreaterThan(196.05);
  await set(page, "glideCentsPerS", 100);
  await expect.poll(async () => Math.abs(cents(220, await playing(page))), { timeout: 15_000 }).toBeLessThan(5);
  // The threshold, the quiet wait and the fade time: together they end the tone, slowly.
  await set(page, "fadeS", 4); await set(page, "thresholdDb", -10); await r.sing(220, 0.1);
  await page.waitForTimeout(1500); await phase(page, "Holding the tone");
  await set(page, "quietS", 1); await phase(page, "Fading out");
  // The return wait: with a long one the same voices do not stop the fade, with a short one they do.
  await set(page, "returnS", 10); await set(page, "thresholdDb", -40); await page.waitForTimeout(1500); await phase(page, "Fading out");
  await set(page, "returnS", 1); await phase(page, "Holding the tone");
  await set(page, "thresholdDb", -10); await phase(page, "Fading out");
  const began = Date.now(); await phase(page, "Listening for a steady pitch"); expect(Date.now() - began).toBeGreaterThan(2500);
  // The start wait: with the longest one the same voices do not start it, with the shortest they do.
  await set(page, "commitS", 15); await set(page, "thresholdDb", -40); await page.waitForTimeout(3000); await phase(page, "Listening for a steady pitch");
  await set(page, "commitS", 1); await phase(page, "Holding the tone");
  const want = { thresholdDb: "-40", commitS: "1", holdS: "2", returnS: "1", glideCentsPerS: "100", fadeS: "4", quietS: "1" };
  await page.reload();
  for (const [name, value] of Object.entries(want)) await expect(page.locator(`[data-setting="${name}"]`)).toHaveValue(value);
});
