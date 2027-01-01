import { expect, test } from "@playwright/test";

test.describe("v3.1 Part C: hand-designed Company floor and Campus maps", () => {
  test("renders Company floor and Campus at 100% and zoomed out with zero console errors", async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.addInitScript(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: async () => {
            throw Object.assign(new Error("No hardware"), { name: "NotFoundError" });
          },
          enumerateDevices: async () => [],
        },
        configurable: true,
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Company floor (/o/demo on isolated test DB)
    await page.goto("/o/demo");
    await page.getByLabel("Your name").fill("Company Tester");
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });
    await expect(page.getByTestId("hud")).toContainText("Nearspace Demo");
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath("partC-company-100.png") });

    // Zoom out to Fit with minimap closed to inspect entire 48x32 Company floor
    await page.getByRole("button", { name: "Fit map" }).click();
    await page.getByRole("button", { name: "Map", exact: true }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath("partC-company-zoomed-out.png") });

    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByTestId("leave-confirm-button").click();

    // 2. Campus (/o/campus-test on isolated test DB)
    await page.goto("/o/campus-test");
    await page.getByLabel("Your name").fill("Campus Tester");
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });
    await expect(page.getByTestId("hud")).toContainText("Nearspace Campus");
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath("partC-campus-100.png") });

    // Zoom out to Fit with minimap closed to inspect entire 56x38 Campus
    await page.getByRole("button", { name: "Fit map" }).click();
    await page.getByRole("button", { name: "Map", exact: true }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath("partC-campus-zoomed-out.png") });

    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByTestId("leave-confirm-button").click();

    expect(consoleErrors).toEqual([]);
  });
});
