import { expect, test, type Browser, type Page } from "@playwright/test";

async function joinStudio(browser: Browser, name: string) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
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
  await page.goto("/o/studio-test");
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Enter" }).click();
  await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });
  return { ctx, page, errors };
}

async function leaveCleanly(page: Page, ctx: { close: () => Promise<void> }) {
  try {
    await page.getByRole("button", { name: "Leave" }).click({ timeout: 3_000 });
    await page.getByTestId("leave-confirm-button").click({ timeout: 3_000 });
  } catch {
    // ignore
  }
  await ctx.close();
}

test.describe("v4 Phase D: gong, speaker, two-player arcade, and sound settings", () => {
  test("Alice & Bob play synced Tic-Tac-Toe at the Arcade corner, ring the Gong, and toggle SFX mute", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const [alice, bob] = await Promise.all([
      joinStudio(browser, "Alice"),
      joinStudio(browser, "Bob"),
    ]);

    try {
      // 1. Verify Office sounds & music mute toggle in Settings
      await alice.page.getByRole("button", { name: "Settings" }).click();
      await expect(alice.page.getByTestId("sfx-toggle")).toHaveAttribute("aria-checked", "true");
      await alice.page.getByTestId("sfx-toggle").click();
      await expect(alice.page.getByTestId("sfx-toggle")).toHaveAttribute("aria-checked", "false");
      await alice.page.getByTestId("sfx-toggle").click();
      await alice.page.getByRole("button", { name: "Close settings" }).click();

      // 2. Alice rings the Celebration Gong right next to Reception (tx=15, ty=13)
      await alice.page.keyboard.down("d");
      await expect
        .poll(async () => Number(await alice.page.getByTestId("hud").getAttribute("data-x")), {
          timeout: 6_000,
        })
        .toBeGreaterThan(485);
      await alice.page.keyboard.up("d");
      await alice.page.keyboard.down("w");
      await expect
        .poll(async () => Number(await alice.page.getByTestId("hud").getAttribute("data-y")), {
          timeout: 6_000,
        })
        .toBeLessThan(460);
      await alice.page.keyboard.up("w");
      await alice.page.keyboard.press("e");
      await alice.page.waitForTimeout(250);
      await alice.page.screenshot({ path: testInfo.outputPath("v4D-gong-confetti.png") });

      // 3. Both walk to Central Lounge & open the Arcade Corner (tx=10, ty=8)
      await alice.page.getByRole("button", { name: "Walk to Central Lounge" }).click();
      await bob.page.getByRole("button", { name: "Walk to Central Lounge" }).click();
      await expect
        .poll(async () => Number(await alice.page.getByTestId("hud").getAttribute("data-y")), {
          timeout: 15_000,
        })
        .toBeLessThan(310);
      await expect
        .poll(async () => Number(await bob.page.getByTestId("hud").getAttribute("data-y")), {
          timeout: 15_000,
        })
        .toBeLessThan(310);

      // Walk down & slightly left to Arcade at (tx=10, ty=8 -> x ~ 336, y ~ 272)
      const walkToArcade = async (p: Page) => {
        await p.keyboard.down("s");
        await expect
          .poll(async () => Number(await p.getByTestId("hud").getAttribute("data-y")), {
            timeout: 8_000,
          })
          .toBeGreaterThan(258);
        await p.keyboard.up("s");
        await p.keyboard.down("a");
        await expect
          .poll(async () => Number(await p.getByTestId("hud").getAttribute("data-x")), {
            timeout: 6_000,
          })
          .toBeLessThan(356);
        await p.keyboard.up("a");
      };
      await Promise.all([walkToArcade(alice.page), walkToArcade(bob.page)]);
      await alice.page.waitForTimeout(200);

      await alice.page.keyboard.press("e");
      await bob.page.keyboard.press("e");
      await expect(alice.page.getByTestId("arcade-modal")).toBeVisible({ timeout: 6_000 });
      await expect(bob.page.getByTestId("arcade-modal")).toBeVisible({ timeout: 6_000 });

      // Alice plays X in center (cell 4), Bob sees X live and plays O in corner (cell 0)
      await alice.page.getByTestId("arcade-cell-4").click();
      await expect(bob.page.getByTestId("arcade-cell-4")).toHaveText("X", { timeout: 5_000 });
      await bob.page.getByTestId("arcade-cell-0").click();
      await expect(alice.page.getByTestId("arcade-cell-0")).toHaveText("O", { timeout: 5_000 });

      await alice.page.screenshot({ path: testInfo.outputPath("v4D-arcade-two-player.png") });

      await alice.page.getByRole("button", { name: "Close arcade" }).click();
      await bob.page.getByRole("button", { name: "Close arcade" }).click();

      expect(alice.errors).toEqual([]);
      expect(bob.errors).toEqual([]);
    } finally {
      await leaveCleanly(alice.page, alice.ctx);
      await leaveCleanly(bob.page, bob.ctx);
    }
  });
});
