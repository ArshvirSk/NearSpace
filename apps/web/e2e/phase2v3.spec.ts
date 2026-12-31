import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "1280x720", width: 1280, height: 720 },
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1920x1080", width: 1920, height: 1080 },
] as const;

function overlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

test.describe("v3 Phase 2: design system, screens & responsive HUD layouts", () => {
  test("home shows product in motion, accurate limits, and Light/Dark toggle", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    await expect(page.getByTestId("home-motion-preview")).toBeVisible();
    await expect(page.getByText(/Studio \(10\), Company \(30\)/i).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Try the demo" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create office" })).toBeVisible();

    // Light mode screenshot
    await page.getByRole("button", { name: "Light", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.screenshot({ path: testInfo.outputPath("phase2-home-light.png") });
    await testInfo.attach("phase2-home-light", {
      path: testInfo.outputPath("phase2-home-light.png"),
    });

    // Dark mode screenshot
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.screenshot({ path: testInfo.outputPath("phase2-home-dark.png") });
    await testInfo.attach("phase2-home-dark", {
      path: testInfo.outputPath("phase2-home-dark.png"),
    });
  });

  test("office HUD is full-bleed with non-overlapping panels at 1280x720, 1440x900, and 1920x1080", async ({
    page,
  }, testInfo) => {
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
    await page.goto("/o/demo");
    await page.getByLabel("Your name").fill("Layout Tester");
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });

    // Dismiss tutorial so we can inspect unobstructed HUD layout cleanly.
    const tutorial = page.getByTestId("demo-tip");
    if (await tutorial.isVisible()) {
      await tutorial.getByRole("button", { name: /Dismiss/i }).click();
    }

    // Remote video tiles must NOT render when alone; movable self-view IS visible.
    await expect(page.getByTestId("video-tiles")).toHaveCount(0);
    await expect(page.getByTestId("self-view-tile")).toBeVisible();

    // Open side panel (Chat) and verify zero overlap with minimap or bottom bar across all 3 viewports.
    await page.getByTestId("chat-toggle").click();
    await expect(page.getByTestId("side-panel")).toBeVisible();

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(200);

      const gameBox = await page.getByTestId("game").boundingBox();
      const barBox = await page.getByTestId("bottom-bar").boundingBox();
      const panelBox = await page.getByTestId("side-panel").boundingBox();
      const minimapBox = await page.getByTestId("minimap").boundingBox();

      expect(gameBox).not.toBeNull();
      expect(barBox).not.toBeNull();
      expect(panelBox).not.toBeNull();
      expect(minimapBox).not.toBeNull();

      // Full-bleed map fills entire viewport.
      expect(Math.round(gameBox!.width)).toBe(vp.width);
      expect(Math.round(gameBox!.height)).toBe(vp.height);

      // Bottom bar fits cleanly inside viewport.
      expect(barBox!.x).toBeGreaterThanOrEqual(0);
      expect(barBox!.x + barBox!.width).toBeLessThanOrEqual(vp.width + 1);

      // Side panel must not overlap minimap or bottom bar.
      expect(overlaps(panelBox!, minimapBox!)).toBe(false);
      expect(overlaps(panelBox!, barBox!)).toBe(false);

      const shotPath = testInfo.outputPath(`phase2-office-${vp.name}.png`);
      await page.screenshot({ path: shotPath });
      await testInfo.attach(`phase2-office-${vp.name}`, { path: shotPath });
    }

    // Verify Settings popover (theme + floor finish) and React popover open cleanly.
    await page.getByTestId("settings-toggle").click();
    await expect(page.getByTestId("settings-popover")).toBeVisible();
    await page.getByTestId("theme-slate").click();
    await page.getByTestId("settings-toggle").click();

    await page.getByTestId("react-toggle").click();
    await page.getByRole("button", { name: "Wave" }).click();
    await expect(page.getByTestId("toast")).toContainText("Wave");

    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByTestId("leave-confirm-button").click();
  });
});
