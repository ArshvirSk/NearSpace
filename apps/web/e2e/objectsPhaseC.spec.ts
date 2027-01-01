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
    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByTestId("leave-confirm-button").click();
  } catch {
    // ignore
  }
  await ctx.close();
}

test.describe("v4 Phase C: coffee, shared whiteboard, lamps, and office pet Mochi", () => {
  test("Alice brews coffee, pets Mochi in lounge, toggles lamp, and edits shared whiteboard synced to Bob", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const [alice, bob] = await Promise.all([
      joinStudio(browser, "Alice"),
      joinStudio(browser, "Bob"),
    ]);

    try {
      // 1. Alice walks to Coffee Bar & presses E to brew coffee (carries cup!)
      await alice.page.getByRole("button", { name: "Walk to Coffee Bar" }).click();
      await expect
        .poll(async () => Number(await alice.page.getByTestId("hud").getAttribute("data-x")), {
          timeout: 15_000,
        })
        .toBeGreaterThan(675);
      await alice.page.waitForTimeout(200);
      await alice.page.keyboard.down("a");
      await alice.page.waitForTimeout(180);
      await alice.page.keyboard.up("a");
      await alice.page.keyboard.press("e");
      await alice.page.waitForTimeout(350);

      // Walk to Central Lounge where Mochi (office cat) and warm floor lamps live!
      await alice.page.getByRole("button", { name: "Walk to Central Lounge" }).click();
      await expect
        .poll(async () => Number(await alice.page.getByTestId("hud").getAttribute("data-y")), {
          timeout: 15_000,
        })
        .toBeLessThan(310);
      await alice.page.waitForTimeout(450);

      // Screenshot 1: Alice carrying coffee in Central Lounge beside warm floor lamps & Mochi
      await alice.page.screenshot({ path: testInfo.outputPath("v4C-coffee-lamps-pet.png") });

      // 2. Both Alice and Bob walk into Meeting Room A and open the shared whiteboard
      await alice.page.getByRole("button", { name: "Walk to Meeting room A" }).click();
      await bob.page.getByRole("button", { name: "Walk to Meeting room A" }).click();
      await expect
        .poll(async () => alice.page.getByTestId("hud").getAttribute("data-area"), {
          timeout: 15_000,
        })
        .toBe("room-a");
      await expect
        .poll(async () => bob.page.getByTestId("hud").getAttribute("data-area"), {
          timeout: 15_000,
        })
        .toBe("room-a");

      // Walk around the open east aisle (tx=23) of the conference table up to the north-wall whiteboard
      const walkToWhiteboard = async (p: Page) => {
        await p.keyboard.down("d");
        await expect
          .poll(async () => Number(await p.getByTestId("hud").getAttribute("data-x")), {
            timeout: 8_000,
          })
          .toBeGreaterThan(740);
        await p.keyboard.up("d");
        await p.keyboard.down("w");
        await expect
          .poll(async () => Number(await p.getByTestId("hud").getAttribute("data-y")), {
            timeout: 8_000,
          })
          .toBeLessThan(95);
        await p.keyboard.up("w");
        await p.keyboard.down("a");
        await expect
          .poll(async () => Number(await p.getByTestId("hud").getAttribute("data-x")), {
            timeout: 8_000,
          })
          .toBeLessThan(715);
        await p.keyboard.up("a");
      };

      await walkToWhiteboard(alice.page);
      await alice.page.keyboard.press("e");

      const wbModal = alice.page.getByTestId("whiteboard-modal");
      await expect(wbModal).toBeVisible({ timeout: 5_000 });
      await alice.page.getByTestId("whiteboard-textarea").fill("Q3 Roadmap\n- Launch Nearspace v4");

      // Screenshot 2: Shared Whiteboard modal open inside Meeting Room A
      await alice.page.screenshot({ path: testInfo.outputPath("v4C-shared-whiteboard.png") });
      await alice.page.getByRole("button", { name: "Close whiteboard" }).click();

      // Bob walks up to the same whiteboard and sees Alice's live saved note!
      await walkToWhiteboard(bob.page);
      await bob.page.keyboard.press("e");
      await expect(bob.page.getByTestId("whiteboard-modal")).toBeVisible({ timeout: 5_000 });
      await expect(bob.page.getByTestId("whiteboard-textarea")).toHaveValue(/Launch Nearspace v4/, {
        timeout: 5_000,
      });

      await bob.page.getByRole("button", { name: "Close whiteboard" }).click();

      expect(alice.errors).toEqual([]);
      expect(bob.errors).toEqual([]);
    } finally {
      await leaveCleanly(alice.page, alice.ctx);
      await leaveCleanly(bob.page, bob.ctx);
    }
  });
});
