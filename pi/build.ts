// node pi/build.ts <folder>: everything the Pi needs, as plain files.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";
const to = process.argv[2]!, here = import.meta.dirname, src = join(here, "../src");
mkdirSync(join(to, "site"), { recursive: true });
for (const f of ["server.py", "remote.js", "phone.html", "phone.css", "phone.js", "start.sh", "stop.sh", "keep.sh", "network.sh", "speakers.py", "50-resonance.conf", "resonance-guide.service"]) cpSync(join(here, f), join(to, f));
for (const f of ["main", "engine"]) writeFileSync(join(to, "site", `${f}.js`), stripTypeScriptTypes(readFileSync(join(src, `${f}.ts`), "utf8")).replace("./engine.ts", "./engine.js"));
const page = readFileSync(join(src, "index.html"), "utf8"), script = '<script type="module" src="/main.ts"></script>';
if (page.split(script).length !== 2) throw new Error("the page's script has moved");
writeFileSync(join(to, "site/index.html"), page.replace(script, '<script type="module" src="/main.js"></script>\n<script type="module" src="/remote.js"></script>'));
let commit = "a copy without its history\n";
try { commit = execFileSync("git", ["-C", here, "rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { /* it is built all the same */ }
writeFileSync(join(to, "VERSION"), `tjgionet/positive-feedback ${commit}`);
