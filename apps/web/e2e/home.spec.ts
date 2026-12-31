import { expect, test } from "@playwright/test";

test("home page renders pitch and CTAs", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Walk over to talk/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "Try the demo" })).toHaveAttribute("href", "/o/demo");
  await expect(page.getByRole("link", { name: "Create office" })).toHaveAttribute(
    "href",
    "/dashboard/new",
  );
  await page.screenshot({ path: testInfo.outputPath("home.png") });
  await testInfo.attach("home", { path: testInfo.outputPath("home.png") });
});
