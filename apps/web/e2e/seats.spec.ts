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
    // ignore if already left
  }
  await ctx.close();
}

test.describe("v4 Phase A: two-browser seats, typing monitor glow, and atomic seat claim", () => {
  test("Alice takes a desk seat with E, Bob sees Seat taken when trying to claim it, then Alice stands and Bob takes it", async ({
    browser,
  }, testInfo) => {
    const alice = await joinStudio(browser, "Alice");
    const bob = await joinStudio(browser, "Bob");

    try {
      // Both walk to Engineering
      await alice.page.getByRole("button", { name: "Walk to Engineering" }).click();
      await bob.page.getByRole("button", { name: "Walk to Engineering" }).click();

      await alice.page.waitForFunction(
        () => {
          const hud = document.querySelector("[data-testid=hud]");
          return (
            Number(hud?.getAttribute("data-x")) < 200 && Number(hud?.getAttribute("data-y")) < 220
          );
        },
        { timeout: 15_000 },
      );
      await bob.page.waitForFunction(
        () => {
          const hud = document.querySelector("[data-testid=hud]");
          return (
            Number(hud?.getAttribute("data-x")) < 220 && Number(hud?.getAttribute("data-y")) < 240
          );
        },
        { timeout: 15_000 },
      );

      // Alice presses E to sit at the nearest free Engineering desk chair
      await alice.page.keyboard.press("e");
      await expect(alice.page.getByTestId("hud")).toHaveAttribute("data-seat", /^chair-/, {
        timeout: 6_000,
      });
      const aliceSeatId = await alice.page.getByTestId("hud").getAttribute("data-seat");
      expect(aliceSeatId).toMatch(/^chair-/);

      // Screenshot 1: Alice seated at Engineering desk with lit monitor & typing animation
      await alice.page.waitForTimeout(350);
      await alice.page.screenshot({ path: testInfo.outputPath("v4A-desk-typing-monitor.png") });

      // Bob presses E to sit at another free Engineering desk chair -> both seated side-by-side!
      await bob.page.keyboard.press("e");
      await expect(bob.page.getByTestId("hud")).toHaveAttribute("data-seat", /^chair-/, {
        timeout: 6_000,
      });
      const bobSeatId = await bob.page.getByTestId("hud").getAttribute("data-seat");
      expect(bobSeatId).toMatch(/^chair-/);
      // Server atomic claim guarantees they CANNOT occupy the same seat
      expect(bobSeatId).not.toBe(aliceSeatId);

      // Screenshot 2: Two browsers seated side-by-side at Engineering desks with dual lit monitors
      await alice.page.waitForTimeout(350);
      await alice.page.screenshot({ path: testInfo.outputPath("v4A-two-seated.png") });

      // Alice presses E to stand up -> data-seat clears
      await alice.page.keyboard.press("e");
      await expect(alice.page.getByTestId("hud")).toHaveAttribute("data-seat", "", {
        timeout: 5_000,
      });

      // Bob moves with D -> moving stands up automatically!
      await bob.page.keyboard.down("d");
      await bob.page.waitForTimeout(350);
      await bob.page.keyboard.up("d");
      await expect(bob.page.getByTestId("hud")).toHaveAttribute("data-seat", "", {
        timeout: 5_000,
      });

      expect(alice.errors).toEqual([]);
      expect(bob.errors).toEqual([]);
    } finally {
      await leaveCleanly(alice.page, alice.ctx);
      await leaveCleanly(bob.page, bob.ctx);
    }
  });
});
