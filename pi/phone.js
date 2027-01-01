// The phone's page. It shows only what the guide says it is doing, never what was pressed.
const $ = (id) => document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (path, body) => { const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); await r.text(); return r; }; // read, or the browser keeps memory for it
const enter = (yes) => { $("enter").hidden = !yes; $("guide").hidden = yes; };
let wanted = null; // what was pressed last, until the guide has done it
const LATE = 9000, NOT_DONE = "The guide did not do that. Press again. If it still does not, unplug the Pi and plug it in again.";
let locked = false, asked = 0;
const unset = new Map(); // what a finger set, until the guide has it: the slider keeps it, and it is sent again if it is lost
$("enter").addEventListener("submit", async (e) => {
  e.preventDefault();
  try { const r = await post("/pin", { pin: $("pin").value.trim() }); $("refused").textContent = r.ok ? "" : r.status === 429 ? "Too many wrong PINs. Wait 10 minutes." : "That is not the PIN."; if (r.ok) { $("pin").value = ""; enter(false); void look(); } } catch { $("refused").textContent = "The Pi does not answer."; }
});
async function ask(body) { wanted = { ...body, at: Date.now() }; try { const r = await post("/ask", body); if (r.status === 401) enter(true); else if (!r.ok) throw 0; return r.ok; } catch { wanted = null; $("problem").textContent = "The Pi did not get that. Press again."; return false; } }
$("lock").addEventListener("click", async () => { asked = Date.now(); $("lock").disabled = true; await ask({ lock: !locked }); await look(); });
/** Sends a setting, and again only if it did not arrive: sending again what did could undo what another phone set since. One message at a time, always with the newest value. */
async function put(name, value) {
  const was = unset.get(name); if (was) { if (was.value !== value) Object.assign(was, { value, at: Date.now(), id: undefined }); return; }
  const w = { value, at: Date.now(), id: undefined }; unset.set(name, w);
  for (; unset.get(name) === w; await wait(100)) {
    if (w.id !== undefined) continue;
    const v = w.value;
    try {
      const r = await fetch("/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, value: v }), signal: AbortSignal.timeout(4000) });
      if (r.status === 401) { await r.text(); unset.clear(); enter(true); } else if (r.ok) { const { id } = await r.json(); if (w.value === v) w.id = id; } else await r.text();
    } catch { await wait(400); }
  }
}
function setting(s, done) {
  let l = $("settings").querySelector(`[data-name="${CSS.escape(s.name)}"]`);
  if (!l) {
    l = document.createElement("label"); l.dataset.name = s.name;
    const row = document.createElement("span"), out = document.createElement("output"), c = document.createElement("input");
    row.className = "name"; row.append(s.label, out); c.type = "range"; c.min = s.min; c.max = s.max; c.step = s.step; l.append(row, c); $("settings").append(l);
    const no = document.createElement("small"); no.setAttribute("role", "alert"); l.append(no);
    // Some phones do not say when the finger lets go, so each move counts.
    for (const e of ["input", "change"]) c.addEventListener(e, () => { no.textContent = ""; out.textContent = `${c.value} ${l.dataset.unit}`; void put(s.name, Number(c.value)); });
  }
  l.dataset.unit = s.says.split(" ").slice(1).join(" ");
  const w = unset.get(s.name);
  const has = w?.id !== undefined && done >= w.id, late = w && !has && Date.now() - w.at > LATE;
  if (has || late) { unset.delete(s.name); if (late) l.querySelector("small").textContent = "Not set: the guide did not get it. Try again."; }
  if (!unset.has(s.name)) { l.querySelector("input").value = s.value; l.querySelector("output").textContent = s.says; }
}
let open = false; // the list of speakers is shown once asked for
const speak = async (body) => { try { const r = await post("/speaker", body); if (r.status === 401) enter(true); else if (!r.ok) $("note").textContent = "Not now. Try again in a moment."; } catch { $("note").textContent = "The Pi did not get that. Press again."; } await look(); };
$("look").addEventListener("click", () => { open = true; $("look").disabled = true; void speak({ look: true }); });
let drawn = "";
function speaker(s, isLocked) {
  $("speaker").hidden = !s; $("silent").hidden = !s || s.ready || s.busy !== ""; if (!s) return;
  const not = s.bluetooth ? `${s.name} is not connected. The guide is silent until it is back.` : "The headphone socket is not ready.";
  $("silent").textContent = not; $("through").textContent = s.busy ? `Connecting to ${s.busy}…` : `${s.name}: ${s.ready ? "connected" : "not connected"}`;
  const may = !(isLocked && s.ready) && !s.busy; $("look").disabled = !may || s.looking; $("look").textContent = s.looking ? "Looking… put the speaker in pairing mode" : "Find a speaker"; $("first").hidden = !(isLocked && s.ready);
  $("note").textContent = s.note;
  const list = open ? [...s.found.map((f) => ({ id: f.address, name: f.name, says: f.chosen ? "In use" : f.known ? "Used before" : "New", off: f.chosen && s.ready })), { id: "cable", name: "Headphone socket", says: s.bluetooth ? "On the Pi" : "In use", off: !s.bluetooth }] : [];
  const now = JSON.stringify([list, may]); if (now === drawn) return; drawn = now; // made again only when it changes, so a finger does not miss
  $("found").replaceChildren(...list.map((f) => { const b = document.createElement("button"), t = document.createElement("span"); b.type = "button"; b.className = "plain"; b.disabled = !may || f.off; t.textContent = f.says; b.append(f.name, t); b.addEventListener("click", () => void speak({ use: f.id })); return b; }));
}
const nothing = (text) => { $("phase").textContent = text; for (const i of ["playing", "heard", "room", "output"]) $(i).textContent = "–"; $("lock").disabled = true; };
async function look() {
  let r; try { r = await fetch("/state", { signal: AbortSignal.timeout(4000) }); } catch { nothing("No connection to the Pi"); return; }
  if (r.status === 401) { await r.text(); enter(true); return; }
  const all = await r.json(), g = all.guide; enter(false); speaker(all.speaker, g?.locked);
  if (!g) { nothing("The guide is not running on the Pi"); return; }
  const changed = g.locked !== locked; locked = g.locked;
  for (const i of ["phase", "playing", "heard", "room", "output"]) $(i).textContent = g[i];
  if (wanted && g.locked === wanted.lock) wanted = null;
  $("problem").textContent = g.problem || (wanted && Date.now() - wanted.at > LATE ? NOT_DONE : "");
  $("lock").textContent = locked ? "Unlock" : "Lock"; if (changed || Date.now() - asked > 3000) { $("lock").disabled = false; if (changed) asked = 0; }
  for (const s of g.settings) setting(s, g.done);
}
(async () => { for (;;) { if (!document.hidden) await look(); await wait($("enter").hidden ? 500 : 3000); } })();
