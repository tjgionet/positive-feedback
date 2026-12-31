// npm start: serves the trial on this computer. A browser gives a page the microphone only over https or on localhost.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";

const port = Number(process.env["PORT"] ?? 4173);
const file = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const script = (name: string) => () => ({ type: "text/javascript", text: stripTypeScriptTypes(file(name)) });
const FILES: Record<string, () => { type: string; text: string }> = { "/": () => ({ type: "text/html", text: file("index.html") }), "/main.ts": script("main.ts"), "/engine.ts": script("engine.ts") };
createServer((q, r) => {
  const f = FILES[(q.url ?? "/").split("?")[0]!]?.();
  r.writeHead(f ? 200 : 404, { "content-type": `${f?.type ?? "text/plain"}; charset=utf-8`, "cache-control": "no-store" });
  r.end(f?.text ?? "Not found");
}).listen(port, "127.0.0.1", () => console.log(`Open http://localhost:${port}`));
