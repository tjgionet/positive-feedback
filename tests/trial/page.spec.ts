// The trial's page in a real browser, whose microphone hears a made-up voice at 146.8 Hz.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const RATE = 48_000, HZ = 146.8, WAV = join(tmpdir(), "resonance-trial", `voice-${process.pid}.wav`);
const samples = Buffer.alloc(RATE * 10 * 2);
for (let i = 0; i < RATE * 10; i++) samples.writeInt16LE(Math.round(6000 * [1, 0.6, 0.4].reduce((s, a, k) => s + a * Math.sin(2 * Math.PI * Math.round(HZ * 10) / 10 * (k + 1) * i / RATE), 0)), i * 2);
const head = Buffer.alloc(44);
head.write("RIFF", 0); head.writeUInt32LE(36 + samples.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(samples.length, 40);
mkdirSync(join(tmpdir(), "resonance-trial"), { recursive: true }); writeFileSync(WAV, Buffer.concat([head, samples]));
test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${WAV}`] } });

test("lock finds the voice's pitch and holds it at full output; unlock fades to silence", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem("resonance-trial", JSON.stringify({ thresholdDb: -45, commitS: 1, fadeS: 1 })));
  await page.goto("/");
  await expect(page.locator("#phase")).toHaveText("Unlocked");
  await page.getByRole("button", { name: "Lock", exact: true }).click();
  await expect(page.locator("#phase")).toHaveText("Holding the tone", { timeout: 10_000 });
  await expect(page.locator("#output")).toHaveText("100%");
  expect(Math.abs(Number(await page.locator("#playing").textContent()) - HZ)).toBeLessThan(0.6);
  await page.screenshot({ path: test.info().outputPath("holding.png"), fullPage: true });
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator("#phase")).toHaveText("Unlocked", { timeout: 5_000 });
  await expect(page.locator("#output")).toHaveText("0%");
  await page.getByRole("button", { name: "Check the sound" }).click();
  await expect(page.locator("#checked")).toContainText("the microphone hears 146.8 Hz", { timeout: 10_000 });
  await page.getByRole("button", { name: "Lock", exact: true }).click();
  await expect(page.locator("#phase")).toHaveText("Holding the tone", { timeout: 10_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
