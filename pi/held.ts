// node pi/held.ts [folder built by build.ts] [port]: the browser does not hold on to more and more memory while the guide and a phone talk. The Pi's ran out after 90 seconds.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
const made = process.argv[2] ? undefined : mkdtempSync(join(tmpdir(), "held-")), dir = process.argv[2] ?? made!, port = Number(process.argv[3] ?? 4274);
if (made) execFileSync("node", [join(import.meta.dirname, "build.ts"), made]);
const server = spawn("python3", [join(dir, "server.py")], { env: { ...process.env, QUIET: "1", LOCAL_PORT: String(port), PHONE_PORT: String(port + 4000) }, stdio: "inherit" });
const host = await chromium.launchServer(), browser = await chromium.connect(host.wsEndpoint()), wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
/** The MB of memory shared between the browser's programs, each piece counted once. */
function shared(): number {
  const parents = new Map(readdirSync("/proc").filter((p) => /^\d+$/.test(p)).flatMap((p) => { try { return [[p, readFileSync(`/proc/${p}/stat`, "utf8").split(") ")[1]!.split(" ")[1]!] as const]; } catch { return []; } }));
  const ours = (p: string | undefined): boolean => p !== undefined && p !== "0" && (p === String(host.process().pid) || ours(parents.get(p))), pieces = new Map<string, number>();
  for (const p of parents.keys()) if (ours(p)) try { for (const f of readdirSync(`/proc/${p}/fd`)) try { const at = `/proc/${p}/fd/${f}`; if (/chromium|memfd/i.test(readlinkSync(at)) && readlinkSync(at).includes("deleted")) { const s = statSync(at); pieces.set(`${s.dev}:${s.ino}`, s.size); } } catch { /* closed meanwhile */ } } catch { /* ended meanwhile */ }
  return [...pieces.values()].reduce((a, b) => a + b, 0) / 1e6;
}
try {
  await wait(1); const guide = await browser.newPage(); await guide.goto(`http://127.0.0.1:${port}`);
  const phone = await browser.newPage(); await phone.goto(`http://127.0.0.1:${port + 4000}`); await phone.getByLabel("PIN").fill(readFileSync(join(dir, "pin"), "utf8")); await phone.getByRole("button", { name: "Open" }).click(); await phone.locator("#guide").waitFor();
  await wait(5); const first = shared(); await wait(35); const grew = shared() - first;
  console.log(`held ${first.toFixed(0)} MB at first, and ${grew.toFixed(0)} MB more after 35 s`);
  if (grew > 20) throw new Error("the browser holds more and more memory");
  console.log("ok  the browser does not hold more and more memory");
} finally { await browser.close(); await host.close(); server.kill(); if (made) rmSync(made, { recursive: true, force: true }); }
