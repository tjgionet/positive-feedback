// The phone's page. It shows only what the guide says it is doing, never what was pressed.
const $ = (id) => document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (path, body) => { const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); await r.text(); return r; }; // read, or the browser keeps memory for it
const enter = (yes) => { $("enter").hidden = !yes; $("guide").hidden = yes; };
let wanted = null; // what was pressed last, until the guide has done it
const LATE = 9000, NOT_DONE = "The guide did not do that. Press again. If it still does not, unplug the Pi and plug it in again.";
let locked = false, asked = 0, held = new Map(); // held: a setting under the finger, or just let go, is not moved by what the guide says
$("enter").addEventListener("submit", async (e) => {
  e.preventDefault();
  try { const r = await post("/pin", { pin: $("pin").value.trim() }); $("refused").textContent = r.ok ? "" : r.status === 429 ? "Too many wrong PINs. Wait 10 minutes." : "That is not the PIN."; if (r.ok) { $("pin").value = ""; enter(false); void look(); } } catch { $("refused").textContent = "The Pi does not answer."; }
});
async function ask(body) { wanted = { ...body, at: Date.now() }; try { const r = await post("/ask", body); if (r.status === 401) enter(true); else if (!r.ok) throw 0; return r.ok; } catch { wanted = null; $("problem").textContent = "The Pi did not get that. Press again."; return false; } }
$("lock").addEventListener("click", async () => { asked = Date.now(); $("lock").disabled = true; await ask({ lock: !locked }); await look(); });
function setting(s) {
  let l = $("settings").querySelector(`[data-name="${CSS.escape(s.name)}"]`);
  if (!l) {
    l = document.createElement("label"); l.dataset.name = s.name;
    const row = document.createElement("span"), out = document.createElement("output"), c = document.createElement("input");
    row.className = "name"; row.append(s.label, out); c.type = "range"; c.min = s.min; c.max = s.max; c.step = s.step; l.append(row, c); $("settings").append(l);
    c.addEventListener("input", () => { held.set(s.name, Date.now() + 60000); out.textContent = `${c.value} ${l.dataset.unit}`; });
    c.addEventListener("change", async () => { held.set(s.name, Date.now() + 1500); await ask({ name: s.name, value: Number(c.value) }); });
  }
  l.dataset.unit = s.says.split(" ").slice(1).join(" ");
  if ((held.get(s.name) ?? 0) < Date.now()) { l.querySelector("input").value = s.value; l.querySelector("output").textContent = s.says; }
}
const nothing = (text) => { $("phase").textContent = text; for (const i of ["playing", "heard", "room", "output"]) $(i).textContent = "–"; $("lock").disabled = true; };
async function look() {
  let r; try { r = await fetch("/state", { signal: AbortSignal.timeout(4000) }); } catch { nothing("No connection to the Pi"); return; }
  if (r.status === 401) { await r.text(); enter(true); return; }
  const g = (await r.json()).guide; enter(false);
  if (!g) { nothing("The guide is not running on the Pi"); return; }
  const changed = g.locked !== locked; locked = g.locked;
  for (const i of ["phase", "playing", "heard", "room", "output"]) $(i).textContent = g[i];
  if (wanted && ("lock" in wanted ? g.locked === wanted.lock : g.settings.some((s) => s.name === wanted.name && s.value === wanted.value))) wanted = null;
  $("problem").textContent = g.problem || (wanted && Date.now() - wanted.at > LATE ? NOT_DONE : "");
  $("lock").textContent = locked ? "Unlock" : "Lock"; if (changed || Date.now() - asked > 3000) { $("lock").disabled = false; if (changed) asked = 0; }
  g.settings.forEach(setting);
}
(async () => { for (;;) { if (!document.hidden) await look(); await wait($("enter").hidden ? 500 : 3000); } })();
