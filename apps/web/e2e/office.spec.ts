import { expect, test, type Browser, type Page } from "@playwright/test";

async function enter(browser: Browser, name: string, avatar: number) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const page = await context.newPage();
  await page.goto("/play");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel(`Avatar ${avatar}`).check({ force: true });
  await page.getByRole("button", { name: "Enter" }).click();
  await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });
  return page;
}

const hud = async (page: Page) => {
  const el = page.getByTestId("hud");
  return {
    x: Number(await el.getAttribute("data-x")),
    y: Number(await el.getAttribute("data-y")),
    people: Number(await el.getAttribute("data-people")),
    others: JSON.parse((await el.getAttribute("data-others")) ?? "[]") as {
      x: number;
      y: number;
    }[],
  };
};

test("device check explains missing/blocked media and still lets you enter", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => {
          throw Object.assign(new Error("Permission denied"), { name: "NotAllowedError" });
        },
        enumerateDevices: async () => [],
      },
      configurable: true,
    });
  });
  await page.goto("/play");
  await expect(page.getByTestId("device-error")).toContainText(/blocked|allow/i);
  await page.getByLabel("Your name").fill("NoCam");
  await page.getByRole("button", { name: "Enter" }).click();
  await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });
});

test("two people see each other move, proximity updates, and walls hold", async ({
  browser,
}, testInfo) => {
  const a = await enter(browser, "Asha", 2);
  const b = await enter(browser, "Ben", 5);

  await expect.poll(async () => (await hud(a)).people).toBe(2);
  await expect.poll(async () => (await hud(b)).people).toBe(2);

  // Both spawn near each other on the open floor, so proximity connects.
  await expect(a.getByTestId("audience")).toContainText("Ben", { timeout: 5000 });
  await expect(a.getByTestId("tile-Ben")).toBeVisible();

  await a.screenshot({ path: testInfo.outputPath("office-near.png") });
  await testInfo.attach("office-near", { path: testInfo.outputPath("office-near.png") });

  // A walks up for 700 ms. B must see A's drawn position follow.
  const startA = await hud(a);
  const bSeesBefore = (await hud(b)).others[0]!;
  await a.keyboard.down("w");
  await a.waitForTimeout(700);
  await a.keyboard.up("w");
  await a.waitForTimeout(500);
  const endA = await hud(a);
  expect(startA.y - endA.y).toBeGreaterThan(60);
  await expect
    .poll(async () => Math.abs((await hud(b)).others[0]!.y - endA.y), { timeout: 3000 })
    .toBeLessThan(4);
  expect(Math.abs(bSeesBefore.y - endA.y)).toBeGreaterThan(60);

  // Walk left into the outer wall for 8 seconds: the box must stay inside the map
  // and proximity must disconnect once beyond 200 px.
  await a.keyboard.down("a");
  await a.waitForTimeout(8000);
  await a.keyboard.up("a");
  const wall = await hud(a);
  expect(wall.x).toBeGreaterThanOrEqual(32 + 10 - 1);
  expect(wall.x).toBeLessThan(32 + 10 + 6);
  await expect(a.getByTestId("audience")).toContainText("No one nearby", { timeout: 3000 });
  await expect(a.getByTestId("tile-Ben")).toHaveCount(0);

  await a.screenshot({ path: testInfo.outputPath("office-far.png") });
  await testInfo.attach("office-far", { path: testInfo.outputPath("office-far.png") });
});
