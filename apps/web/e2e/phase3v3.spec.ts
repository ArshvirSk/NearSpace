import { expect, test } from "@playwright/test";

test.describe("v3 Phase 3: calm maps, team props & zero-seam zoom", () => {
  test("renders calm floors, central social hub, team props, and floor finishes cleanly", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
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

    await page.goto("/o/demo");
    await page.getByLabel("Your name").fill("Art Reviewer");
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });

    // Dismiss demo tutorial for unobstructed map inspection.
    const tip = page.getByTestId("demo-tip");
    if (await tip.isVisible()) {
      await tip.getByRole("button", { name: /Dismiss/i }).click();
    }

    // 1. Reception + Central Social Hub (Warm oak floor)
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath("phase3-reception-hub.png") });
    await testInfo.attach("phase3-reception-hub", {
      path: testInfo.outputPath("phase3-reception-hub.png"),
    });

    // 2. Walk to Engineering via minimap to inspect dual-monitor desks, server racks & tucked chairs.
    await page.getByRole("button", { name: "Walk to Engineering" }).click();
    await page.waitForFunction(
      () => Number(document.querySelector("[data-testid=hud]")?.getAttribute("data-y")) < 420,
      { timeout: 15_000 },
    );
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath("phase3-engineering-design.png") });
    await testInfo.attach("phase3-engineering-design", {
      path: testInfo.outputPath("phase3-engineering-design.png"),
    });

    // 3. Switch to Fit zoom (full-floor overview) & Slate finish via Settings to verify zero seams.
    await page.getByRole("button", { name: "Fit map" }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath("phase3-full-warm.png") });
    await testInfo.attach("phase3-full-warm", {
      path: testInfo.outputPath("phase3-full-warm.png"),
    });

    await page.getByTestId("settings-toggle").click();
    await page.getByTestId("theme-slate").click();
    await page.getByTestId("settings-toggle").click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath("phase3-full-slate.png") });
    await testInfo.attach("phase3-full-slate", {
      path: testInfo.outputPath("phase3-full-slate.png"),
    });

    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByTestId("leave-confirm-button").click();
  });
});
