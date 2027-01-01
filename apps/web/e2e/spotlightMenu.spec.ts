import { expect, test } from "@playwright/test";

test.describe("v4 Phase B: custom right-click menu, spotlight, Home & Find me", () => {
  test("renders open-floor spotlight, room spotlight, custom right-click menu, and Home/Find me buttons", async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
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
    await page.goto("/o/studio-test");
    await page.getByLabel("Your name").fill("Spotlight Tester");
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });

    // Home and Find me buttons visible beside zoom
    await expect(page.getByTestId("btn-home-spot")).toBeVisible();
    await expect(page.getByTestId("btn-find-me")).toBeVisible();

    // Wait a moment for spotlight to render on open floor
    await page.waitForTimeout(350);

    // Right-click on the open floor near center -> opens custom context menu (not browser menu)
    await page.mouse.click(720, 420, { button: "right" });
    await expect(page.getByTestId("map-context-menu")).toBeVisible();
    await expect(page.getByTestId("ctx-go-here")).toBeVisible();
    await expect(page.getByTestId("ctx-set-home")).toBeVisible();

    // Screenshot 1: Open-floor hearing circle spotlight + custom right-click menu + Home/Find me buttons
    await page.screenshot({ path: testInfo.outputPath("v4B-open-spotlight-menu.png") });

    // Save home spot via keyboard navigation (ArrowDown -> Enter)
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("map-context-menu")).toHaveCount(0);
    await expect(page.getByText("Saved as your home spot.")).toBeVisible();

    // Open menu again and verify Escape closes it cleanly
    await page.mouse.click(720, 420, { button: "right" });
    await expect(page.getByTestId("map-context-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("map-context-menu")).toHaveCount(0);

    // Walk into Meeting room A -> spotlight smoothly lights the whole room & dims outside!
    await page.getByRole("button", { name: "Walk to Meeting room A" }).click();
    await page.waitForFunction(
      () => document.querySelector("[data-testid=hud]")?.getAttribute("data-area") === "room-a",
      { timeout: 15_000 },
    );
    await page.waitForTimeout(500);

    // Screenshot 2: Inside Meeting Room A — whole room lit, outside softly dimmed, signs readable
    await page.screenshot({ path: testInfo.outputPath("v4B-room-spotlight.png") });

    // Toggle spotlight off & back on in Settings popover
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByTestId("spotlight-toggle")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("spotlight-strength")).toBeVisible();
    await page.getByTestId("spotlight-toggle").click();
    await expect(page.getByTestId("spotlight-toggle")).toHaveAttribute("aria-checked", "false");
    await page.getByTestId("spotlight-toggle").click();
    await expect(page.getByTestId("spotlight-toggle")).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Close settings" }).click();

    // Click Find me and Home buttons
    await page.getByTestId("btn-find-me").click();
    await page.getByTestId("btn-home-spot").click();
    await expect(page.getByText("Walking to your home spot")).toBeVisible();

    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByTestId("leave-confirm-button").click();

    expect(errors).toEqual([]);
  });
});
