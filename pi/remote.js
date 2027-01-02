// Runs in the guide's page on the Pi. It does what the phone asks, by pressing the page's own controls, and says what the guide is doing.
const $ = (id) => document.getElementById(id), controls = [...document.querySelectorAll("[data-setting]")];
// Every answer is read, also one that says nothing: the browser sets 2 MB aside for each that is not, and the Pi runs out.
// One that takes longer than it may has failed: a server that hangs is as good as gone.
const call = async (path, o, most = 4000) => { const r = await fetch(path, { ...o, signal: AbortSignal.timeout(most) }), text = await r.text(); return { status: r.status, body: text === "" ? undefined : JSON.parse(text) }; };
let last = 0, press = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const label = (c) => [...c.parentElement.childNodes].find((n) => n.nodeType === 3)?.textContent.trim() ?? "";
const state = () => ({
  done: last, // the last thing asked that these settings already show
  locked: $("lock").dataset.on === "yes", phase: $("phase").textContent, playing: $("playing").textContent, heard: $("heard").textContent, room: $("db").textContent, output: $("output").textContent, problem: $("problem").textContent,
  settings: controls.map((c) => ({ name: c.dataset.setting, label: label(c), value: Number(c.value), min: Number(c.min), max: Number(c.max), step: Number(c.step), says: c.parentElement.querySelector("output").textContent })),
});
/** Presses until the guide is as asked, or a later press asks for something else. */
async function lock(want, id) {
  for (let i = 0; i < 20 && id === press && (($("lock").dataset.on === "yes") !== want); i++) { $("lock").click(); await wait(500); if ($("problem").textContent !== "") return; }
}
async function obey() {
  let run; while (run === undefined) { try { ({ id: last, run } = (await call("/agent/now")).body); } catch { await wait(1000); } } // What was asked before this page opened is not done: the guide starts silent.
  for (;;) {
    try {
      const r = await call(`/agent/next?after=${last}&run=${run}`, {}, 30_000);
      if (r.status !== 200) { if (r.status !== 204) await wait(1000); continue; }
      const got = r.body, ask = got.ask; last = got.id; run = got.run;
      if (typeof ask.lock === "boolean") void lock(ask.lock, ++press);
      const c = controls.find((x) => x.dataset.setting === ask.name);
      if (c && Number.isFinite(ask.value)) { c.value = String(ask.value); c.dispatchEvent(new Event("input", { bubbles: true })); }
    } catch { await wait(1000); }
  }
}
const ALONE = 30_000; // without the server this long, no phone can stop the tone: the guide fades out by itself. It is started again well within this.
let answered = performance.now();
async function tell() { for (;;) { try { const r = await call("/agent/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(state()) }); answered = performance.now(); for (const what of ["speaker", "microphone"]) if (typeof r.body?.[what] === "boolean") document.dispatchEvent(new CustomEvent(what, { detail: r.body[what] })); } catch { if (performance.now() - answered > ALONE) document.dispatchEvent(new CustomEvent("alone")); } await wait(400); } }
void obey(); void tell();
