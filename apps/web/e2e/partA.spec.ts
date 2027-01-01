import { expect, test } from "@playwright/test";

test.describe("v3.1 Part A: bugfix regression suite", () => {
  test("zero console errors, single-selection theme toggle, untruncated minimap, and clear lower-hand UI", async ({
    page,
  }) => {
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
    await page.goto("/");

    // Theme switcher must ALWAYS have strictly 1 selected option.
    const themeGroup = page.getByTestId("theme-toggle");
    await expect(themeGroup.locator('button[aria-pressed="true"]')).toHaveCount(1);
    await themeGroup.getByRole("button", { name: "Dark" }).click();
    await expect(themeGroup.locator('button[aria-pressed="true"]')).toHaveCount(1);
    await themeGroup.getByRole("button", { name: "Light" }).click();
    await expect(themeGroup.locator('button[aria-pressed="true"]')).toHaveCount(1);

    // Reload and confirm zero hydration mismatch & still strictly 1 selected button.
    await page.reload();
    await expect(themeGroup.locator('button[aria-pressed="true"]')).toHaveCount(1);

    // Enter isolated test demo office (does NOT touch real Supabase DB).
    await page.goto("/o/demo");
    await page.getByLabel("Your name").fill("Bugfix Checker");
    await page.getByRole("button", { name: "Enter" }).click();
    await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });

    // Minimap labels must never be truncated with "…".
    const minimapText = await page.getByTestId("minimap").textContent();
    expect(minimapText).toContain("Engineering");
    expect(minimapText).not.toContain("…");

    // Raised hand shows a clear "Lower hand" chip and lowers cleanly on click.
    await page.getByTestId("react-toggle").click();
    await page.getByRole("button", { name: "Raise hand" }).click();
    await expect(page.getByTestId("lower-hand-chip")).toBeVisible();
    await page.getByTestId("lower-hand-chip").getByRole("button", { name: "Lower hand" }).click();
    await expect(page.getByTestId("lower-hand-chip")).toHaveCount(0);

    // Clean leave.
    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByTestId("leave-confirm-button").click();

    expect(consoleErrors).toEqual([]);
  });
});
