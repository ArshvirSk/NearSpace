import { expect, test, type Browser, type Page } from "@playwright/test";

async function enter(browser: Browser, name: string, avatar: number) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const page = await context.newPage();
  await page.goto("/o/demo");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel(`Avatar ${avatar}`, { exact: true }).check({ force: true });
  await page.getByRole("button", { name: "Enter" }).click();
  await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });
  return page;
}

async function leaveCleanly(page: Page) {
  const leaveBtn = page.getByRole("button", { name: "Leave" });
  if (await leaveBtn.isVisible().catch(() => false)) {
    await leaveBtn.click().catch(() => {});
    const confirm = page.getByTestId("leave-confirm-button");
    if (await confirm.isVisible().catch(() => false)) {
      await confirm.click().catch(() => {});
    }
    await page.waitForTimeout(150);
  }
  await page.context().close();
}

const hud = async (page: Page) => {
  const el = page.getByTestId("hud");
  return {
    x: Number(await el.getAttribute("data-x")),
    y: Number(await el.getAttribute("data-y")),
    area: await el.getAttribute("data-area"),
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
  await page.goto("/o/demo");
  await expect(page.getByTestId("device-error")).toContainText(/blocked|allow/i);
  await page.getByLabel("Your name").fill("NoCam");
  await page.getByRole("button", { name: "Enter" }).click();
  await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });
  await page.getByRole("button", { name: "Leave" }).click();
  await expect(page.getByTestId("leave-confirm-dialog")).toBeVisible();
  await page.getByRole("button", { name: "Stay" }).click();
  await expect(page.getByTestId("leave-confirm-dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Leave" }).click();
  await page.getByTestId("leave-confirm-button").click();
  await expect(page.getByRole("status")).toContainText("left");
});

test("two people see each other move, proximity updates, and walls hold", async ({
  browser,
}, testInfo) => {
  const a = await enter(browser, "Asha", 2);
  const b = await enter(browser, "Ben", 5);
  try {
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

    // Step up to the clear east-west corridor (row 24, y ~ 784), then walk left into the outer wall:
    // the box must stay inside the map and proximity must disconnect once beyond 200 px.
    await a.keyboard.down("w");
    await a.waitForFunction(
      () => Number(document.querySelector("[data-testid=hud]")?.getAttribute("data-y")) < 792,
      { timeout: 5000 },
    );
    await a.keyboard.up("w");
    await a.keyboard.down("a");
    await a.waitForTimeout(5500);
    await a.keyboard.up("a");
    const wall = await hud(a);
    expect(wall.x).toBeGreaterThanOrEqual(32 + 10 - 1);
    expect(wall.x).toBeLessThan(32 + 10 + 6);
    await expect(a.getByTestId("audience")).toContainText("No one nearby", { timeout: 3000 });
    await expect(a.getByTestId("tile-Ben")).toHaveCount(0);

    await a.screenshot({ path: testInfo.outputPath("office-far.png") });
    await testInfo.attach("office-far", { path: testInfo.outputPath("office-far.png") });
  } finally {
    await leaveCleanly(a);
    await leaveCleanly(b);
  }
});

test("private room isolates audience from open floor", async ({ browser }, testInfo) => {
  const a = await enter(browser, "Inside", 3);
  const b = await enter(browser, "Outside", 6);
  try {
    await expect.poll(async () => (await hud(a)).people).toBe(2);

    // Move A up into the main corridor (row 12, y ~ 400), right to doorway col 32 (x ~ 1040), then into room-a.
    await a.keyboard.down("w");
    await a.waitForFunction(
      () => Number(document.querySelector("[data-testid=hud]")?.getAttribute("data-y")) < 410,
      { timeout: 8000 },
    );
    await a.keyboard.up("w");

    await a.keyboard.down("d");
    await a.waitForFunction(
      () => Number(document.querySelector("[data-testid=hud]")?.getAttribute("data-x")) > 1030,
      { timeout: 8000 },
    );
    await a.keyboard.up("d");

    await a.keyboard.down("w");
    await a.waitForFunction(
      () => document.querySelector("[data-testid=hud]")?.getAttribute("data-area") === "room-a",
      { timeout: 8000 },
    );
    await a.keyboard.up("w");

    await expect(a.getByTestId("hud")).toContainText("Meeting room A");
    await expect(a.getByTestId("audience")).toContainText("Alone in this room");
    await expect(b.getByTestId("audience")).toContainText("No one nearby");

    await a.screenshot({ path: testInfo.outputPath("office-private-room.png") });
    await testInfo.attach("office-private-room", {
      path: testInfo.outputPath("office-private-room.png"),
    });
  } finally {
    await leaveCleanly(a);
    await leaveCleanly(b);
  }
});

test("chat sends messages without moving avatar and busy blocks proximity", async ({ browser }) => {
  const a = await enter(browser, "ChatA", 1);
  const b = await enter(browser, "ChatB", 4);
  try {
    await expect(a.getByTestId("audience")).toContainText("ChatB", { timeout: 5000 });

    // Open chat and type "wasd hello team" key-by-key — Phaser must not drop WASD/Space or move avatar.
    await a.getByTestId("chat-toggle").click();
    const before = await hud(a);
    const input = a.getByTestId("chat-input");
    await input.click();
    await input.pressSequentially("wasd hello team");
    await expect(input).toHaveValue("wasd hello team");
    await input.press("Enter");
    const after = await hud(a);
    expect(after.x).toBe(before.x);
    expect(after.y).toBe(before.y);

    await b.getByTestId("chat-toggle").click();
    await expect(b.getByTestId("chat-messages")).toContainText("wasd hello team");

    // Switching to busy blocks proximity connections in either direction.
    await a.getByTestId("status-select").selectOption("busy");
    await expect(a.getByTestId("audience")).toContainText("Busy");
    await expect(b.getByTestId("audience")).toContainText("No one nearby", { timeout: 3000 });
  } finally {
    await leaveCleanly(a);
    await leaveCleanly(b);
  }
});
