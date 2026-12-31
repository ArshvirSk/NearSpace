import { expect, test } from "@playwright/test";

test("shows the desktop-recommended notice on small screens", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  try {
    await page.goto("/play");
    await expect(page.getByTestId("small-screen-notice")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Open Nearspace on a laptop" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("shows a clear error for an invalid invite link", async ({ page }) => {
  await page.goto("/o/invalid-link-test-999");
  await expect(page.getByRole("heading", { name: "Can't open office" })).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/invalid|reset|could not/i);
});
