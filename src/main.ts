// The trial's page: the microphone in, the tone out, and a control for each choice that is still open.
import { DEFAULTS, Guide, centsBetween, levelDb, listen, pitchOf, type Settings } from "./engine.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const KEY = "resonance-trial";
const read = (): Settings => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { ...DEFAULTS }; } };
const settings = read(), guide = new Guide(settings);

const UNIT: Partial<Record<keyof Settings, string>> = { thresholdDb: "dB", commitS: "s", holdS: "s", glideCentsPerS: "cents/s", fadeS: "s", quietS: "s" };
const controls = [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-setting]")];
function show() {
  for (const c of controls) {
    const k = c.dataset["setting"] as keyof Settings;
    c.value = String(settings[k]);
    const out = c.parentElement!.querySelector("output");
    if (out) out.textContent = `${settings[k]} ${UNIT[k] ?? ""}`;
  }
  $("mark").style.left = `${place(settings.thresholdDb)}%`;
}
const place = (db: number) => Math.max(0, Math.min(100, (db + 90) / 90 * 100));
for (const c of controls) c.addEventListener("input", () => {
  const k = c.dataset["setting"] as keyof Settings;
  Object.assign(settings, { [k]: k in UNIT ? Number(c.value) : c.value });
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
  stream.getAudioTracks()[0]!.addEventListener("ended", () => { said("The microphone was disconnected."); guide.unlock(); });
  const chosen = mic.value;
  mic.replaceChildren(new Option("The computer's choice", ""), ...(await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput" && d.deviceId !== "default").map((d) => new Option(d.label || "Microphone", d.deviceId)));
  mic.value = chosen;
  return audio;
}
async function close() {
  const a = audio; audio = undefined;
  a?.stream.getTracks().forEach((t) => t.stop());
  await a?.context.close();
}
const said = (text: string) => { $("problem").textContent = text; };
const why = (e: unknown) => (e as Error)?.name === "NotAllowedError" ? "The page may not use the microphone. Allow it in the browser, then try again." : `The microphone did not start: ${(e as Error)?.message ?? e}`;

let awake: { release(): Promise<void> } | undefined, busy = false;
const button = $<HTMLButtonElement>("lock");
button.addEventListener("click", async () => {
  if (busy) return;
  busy = true;
  try {
    if (button.dataset["on"] === "yes") { guide.unlock(); button.dataset["on"] = "no"; }
    else { said(""); await open(); guide.lock(); button.dataset["on"] = "yes"; awake = await navigator.wakeLock?.request("screen").catch(() => undefined); }
  } catch (e) { said(why(e)); await close(); }
  busy = false; draw(undefined);
});
mic.addEventListener("change", async () => { if (guide.phase === "dormant") await close(); else said("The new microphone is used the next time you lock."); });

// The sound check: a short tone at a known pitch, and what comes back.
$("check").addEventListener("click", async () => {
  if (busy || guide.phase !== "dormant") { said("Unlock first, then check the sound."); return; }
  busy = true; said("");
  const out = $("checked"), heard: number[] = [], pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    const a = await open(), t = a.context.currentTime;
    out.textContent = "Listening to the room...";
    await pause(1200); a.ear.getFloatTimeDomainData(a.samples);
    const room = levelDb(a.samples);
    out.textContent = "Playing 220 Hz...";
    a.tone.frequency.value = 220; a.gain.gain.setValueAtTime(0, t + 1.3); a.gain.gain.linearRampToValueAtTime(1, t + 2.3);
    await pause(2000); let loud = -100;
    for (let i = 0; i < 12; i++) { await pause(100); a.ear.getFloatTimeDomainData(a.samples); loud = Math.max(loud, levelDb(a.samples)); const p = pitchOf(a.samples, a.context.sampleRate); if (p) heard.push(p); }
    a.gain.gain.setValueAtTime(1, a.context.currentTime); a.gain.gain.linearRampToValueAtTime(0, a.context.currentTime + 1);
    await pause(1100);
    const p = heard.sort((x, y) => x - y)[Math.floor(heard.length / 2)];
    out.textContent = `The room alone is ${room.toFixed(0)} dB. With the tone it is ${loud.toFixed(0)} dB, and the microphone hears ${p === undefined ? "no clear pitch" : `${p.toFixed(1)} Hz, ${Math.abs(centsBetween(220, p)).toFixed(0)} cents from the 220 Hz played`}.` +
      (loud >= settings.thresholdDb ? " The tone alone is above your threshold, so with \"counts as the room\" it will keep itself going." : "");
  } catch (e) { said(why(e)); out.textContent = ""; }
  await close(); busy = false;
});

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
let last = performance.now();
setInterval(() => {
  const now = performance.now(), seconds = Math.min(1.5, (now - last) / 1000);
  last = now;
  if (audio === undefined || guide.phase === "dormant") return;
  const { context, ear, samples, tone, gain } = audio, until = context.currentTime + 0.12;
  ear.getFloatTimeDomainData(samples);
  const heard = listen(samples, context.sampleRate, settings.own, guide.level > 0 ? guide.hz : undefined), silent = guide.level === 0;
  guide.step(seconds, heard);
  if (guide.hz !== undefined) { if (silent) tone.frequency.setValueAtTime(guide.hz, context.currentTime); else tone.frequency.linearRampToValueAtTime(guide.hz, until); }
  gain.gain.linearRampToValueAtTime(guide.level, until);
  draw(heard);
  if ((guide.phase as string) === "dormant") { button.dataset["on"] = "no"; draw(undefined); setTimeout(() => { if (guide.phase === "dormant" && !busy) void close(); }, 300); void awake?.release(); awake = undefined; }
}, 100);
show(); draw(undefined);
