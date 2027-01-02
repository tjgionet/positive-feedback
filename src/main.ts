// The page: the microphone in, the tone out, and the settings.
import { DEFAULTS, Guide, centsBetween, listen, type Settings } from "./engine.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const KEY = "resonance-guide";
/** The saved settings, taking only numbers for settings there are. */
function read(): Settings {
  const all = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    for (const k of Object.keys(all) as (keyof Settings)[]) { const v = saved[k]; if (typeof v === "number" && Number.isFinite(v)) all[k] = v; }
  } catch { /* what cannot be read is as if nothing was saved */ }
  return all;
}
const settings = read(), guide = new Guide(settings);

const UNIT: Record<keyof Settings, string> = { thresholdDb: "dB", commitS: "s", holdS: "s", returnS: "s", glideCentsPerS: "cents/s", fadeS: "s", quietS: "s" };
const controls = [...document.querySelectorAll<HTMLInputElement>("[data-setting]")];
function show() {
  for (const c of controls) {
    const k = c.dataset["setting"] as keyof Settings;
    c.value = String(settings[k]);
    const out = c.parentElement!.querySelector("output");
    if (out) out.textContent = `${settings[k]} ${UNIT[k]}`;
  }
  $("mark").style.left = `${place(settings.thresholdDb)}%`;
}
const place = (db: number) => Math.max(0, Math.min(100, (db + 90) / 90 * 100));
for (const c of controls) c.addEventListener("input", () => {
  const k = c.dataset["setting"] as keyof Settings;
  settings[k] = Number(c.value);
  localStorage.setItem(KEY, JSON.stringify(settings)); show();
});
$("reset").addEventListener("click", () => { Object.assign(settings, DEFAULTS); localStorage.removeItem(KEY); show(); });
$("copy").addEventListener("click", async () => {
  const text = JSON.stringify(settings);
  try { await navigator.clipboard.writeText(text); $("copied").textContent = "Copied."; } catch { $("copied").textContent = text; }
});

let audio: { context: AudioContext; tone: OscillatorNode; gain: GainNode; ear: AnalyserNode; stream: MediaStream; source: MediaStreamAudioSourceNode; samples: Float32Array<ArrayBuffer> } | undefined;
const mic = $<HTMLSelectElement>("mic");

async function open() {
  if (audio) return audio;
  // The browser's own cleaning is off: it would take the tone, and some of the chant, out of what is heard.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(mic.value ? { deviceId: { exact: mic.value } } : {}) } });
  const context = new AudioContext(), tone = context.createOscillator(), gain = context.createGain(), ear = context.createAnalyser(), source = context.createMediaStreamSource(stream);
  await context.resume();
  gain.gain.value = 0; ear.fftSize = 8192;
  tone.connect(gain).connect(context.destination); tone.start(); source.connect(ear);
  audio = { context, tone, gain, ear, stream, source, samples: new Float32Array(ear.fftSize) };
  stream.getAudioTracks()[0]!.addEventListener("ended", () => { said(NO_MIC); unlock(); });
  void listMicrophones().catch(() => {});
  return audio;
}
/** Fills the menu. Nothing waits for it: on a Raspberry Pi the browser may never give the list. */
async function listMicrophones() {
  const all = await navigator.mediaDevices.enumerateDevices(), chosen = mic.value;
  mic.replaceChildren(new Option("The computer's choice", ""), ...all.filter((d) => d.kind === "audioinput" && d.deviceId !== "default").map((d) => new Option(d.label || "Microphone", d.deviceId)));
  mic.value = chosen;
}
async function close() {
  const a = audio; audio = undefined;
  a?.stream.getTracks().forEach((t) => t.stop());
  await a?.context.close();
}
const NO_MIC = "The microphone was unplugged, so the guide unlocked itself. Plug it in, then press Lock to start again.";
const said = (text: string) => { $("problem").textContent = text; };
const why = (e: unknown) => (e as Error)?.name === "NotAllowedError" ? "The page may not use the microphone. Allow it in the browser, then try again." : `The microphone did not start: ${(e as Error)?.message ?? e}`;

let awake: { release(): Promise<void> } | undefined, busy = false;
const button = $<HTMLButtonElement>("lock");
/** Unlocked and silent: the microphone is let go, once the last of the fade has been played. */
function rest(afterS: number) {
  button.dataset["on"] = "no"; draw(undefined);
  setTimeout(() => { if (guide.phase === "dormant" && !busy) void close(); }, afterS * 1000);
  void awake?.release(); awake = undefined;
}
function unlock() { guide.unlock(); button.dataset["on"] = "no"; if (guide.phase === "dormant") rest(0); }
button.addEventListener("click", async () => {
  if (busy) return;
  busy = true;
  try {
    if (button.dataset["on"] === "yes") unlock();
    else { said(""); await open(); guide.lock(); button.dataset["on"] = "yes"; awake = await navigator.wakeLock?.request("screen").catch(() => undefined); }
  } catch (e) { said(why(e)); await close(); }
  busy = false; draw(undefined);
});
mic.addEventListener("change", async () => { if (guide.phase === "dormant") await close(); else said("The new microphone is used the next time you lock."); });

const PHASE = { dormant: "Unlocked", listening: "Listening for a steady pitch", sounding: "Holding the tone", fading: "Fading out" };
function draw(heard: { hz: number | undefined; db: number } | undefined) {
  document.body.dataset["phase"] = guide.phase;
  $("phase").textContent = PHASE[guide.phase];
  $("playing").textContent = guide.hz === undefined ? "–" : guide.hz.toFixed(1);
  $("heard").textContent = heard?.hz === undefined ? "no clear pitch" : `${heard.hz.toFixed(1)} Hz`;
  $("off").textContent = heard?.hz === undefined || guide.hz === undefined ? "–" : `${centsBetween(guide.hz, heard.hz).toFixed(0)} cents`;
  $("level").style.width = heard === undefined ? "0" : `${place(heard.db)}%`;
  $("db").textContent = heard === undefined ? "–" : `${heard.db.toFixed(0)} dB`;
  $("output").textContent = `${Math.round(guide.level * 100)}%`;
  button.textContent = button.dataset["on"] === "yes" ? "Unlock" : "Lock";
}
/** Where something else looks after the speaker, as on the Raspberry Pi, it says here whether the speaker is there. */
document.addEventListener("speaker", (e) => { guide.silenced = (e as CustomEvent<unknown>).detail === false; });
/** And whether a microphone is plugged in: once it is back, the page no longer says that it is gone. */
document.addEventListener("microphone", (e) => { if ((e as CustomEvent<unknown>).detail === true && $("problem").textContent === NO_MIC) said(""); });
/** And when no phone can reach the guide any more: a tone that nobody can stop fades out. */
document.addEventListener("alone", () => { if (button.dataset["on"] === "yes") { said("The phone page stopped working, so the guide unlocked itself. Press Lock to start it again."); unlock(); } });
let last = performance.now(), heardAt = -1, still = 0;
setInterval(() => {
  const now = performance.now(), seconds = Math.min(1.5, (now - last) / 1000);
  last = now;
  if (audio === undefined || guide.phase === "dormant") return;
  const { context, ear, samples, tone, gain } = audio;
  // The sound's own clock stands still when the computer's sound has stopped: nothing is heard or played then, whatever the guide believes.
  still = context.currentTime === heardAt ? still + seconds : 0; heardAt = context.currentTime;
  if (still >= 5) { still = 0; guide.level = 0; unlock(); void close(); said("The sound stopped working, so the guide unlocked itself. Press Lock to start it again."); return; }
  // A browser calls a page it does not show only once a second: what it plays then takes as long as the step it is for.
  const over = Math.max(0.12, seconds), to = (p: AudioParam, v: number) => { const at = context.currentTime, from = p.value; p.cancelScheduledValues(at); p.setValueAtTime(from, at); p.linearRampToValueAtTime(v, at + over); };
  ear.getFloatTimeDomainData(samples);
  const heard = listen(samples, context.sampleRate, guide.level > 0 ? guide.hz : undefined), silent = guide.level === 0;
  guide.step(seconds, heard);
  if (guide.hz !== undefined) { if (silent) tone.frequency.setValueAtTime(guide.hz, context.currentTime); else to(tone.frequency, guide.hz); }
  to(gain.gain, guide.level);
  draw(heard);
  if ((guide.phase as string) === "dormant") rest(over + 0.2);
}, 100);
show(); draw(undefined);
