// Found on a Raspberry Pi on 2026-12-31: its browser never gave the list of microphones, and the guide waited for it and never locked.
import { expect, test } from "@playwright/test";
test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] } });

test("The guide locks and unlocks when the browser never gives the list of microphones", async ({ page }) => {
  await page.addInitScript(() => { navigator.mediaDevices.enumerateDevices = () => new Promise(() => {}); });
  await page.goto("/");
  await page.getByRole("button", { name: "Lock", exact: true }).click();
  await expect(page.locator("#phase")).not.toHaveText("Unlocked");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator("#phase")).toHaveText("Unlocked", { timeout: 10_000 });
});

test("The menu lists the microphones once the browser gives them", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Lock", exact: true }).click();
  await expect.poll(() => page.locator("#mic option").count()).toBeGreaterThan(1);
});
