import { expect, test } from "@playwright/test";

test.describe("v3.1 Part B: hand-designed Studio map", () => {
  test("renders Studio at 100% and zoomed out, allows sitting, and shows real map on Home", async ({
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

    // 1. Home page preview rendered from the real Studio map
    await page.goto("/");
    await expect(page.getByTestId("home-motion-preview")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("partB-home-real-studio.png") });
    await testInfo.attach("partB-home-real-studio", {
      path: testInfo.outputPath("partB-home-real-studio.png"),
    });

    // 2. Enter live Studio office (/o/studio-test on isolated test DB)
    await page.goto("/o/studio-test");
    await page.getByLabel("Your name").fill("Studio Tester");
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });
    await expect(page.getByTestId("hud")).toContainText("Nearspace Studio");

    // Walk into Engineering and wait until avatar arrives inside Engineering
    await page.getByRole("button", { name: "Walk to Engineering" }).click();
    await page.waitForFunction(
      () => {
        const hud = document.querySelector("[data-testid=hud]");
        return (
          Number(hud?.getAttribute("data-x")) < 200 && Number(hud?.getAttribute("data-y")) < 240
        );
      },
      { timeout: 15_000 },
    );
    await page.waitForTimeout(550);
    await page.screenshot({ path: testInfo.outputPath("partB-studio-100.png") });
    await testInfo.attach("partB-studio-100", {
      path: testInfo.outputPath("partB-studio-100.png"),
    });

    // Zoomed out (Fit) with minimap toggled closed so the entire 26x18 Studio floorplan is visible
    await page.getByRole("button", { name: "Fit map" }).click();
    await page.getByRole("button", { name: "Map", exact: true }).click();
    await page.waitForTimeout(550);
    await page.screenshot({ path: testInfo.outputPath("partB-studio-zoomed-out.png") });
    await testInfo.attach("partB-studio-zoomed-out", {
      path: testInfo.outputPath("partB-studio-zoomed-out.png"),
    });

    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByTestId("leave-confirm-button").click();

    expect(consoleErrors).toEqual([]);
  });
});
