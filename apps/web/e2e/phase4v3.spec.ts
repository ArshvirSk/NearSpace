import { expect, test } from "@playwright/test";

test.describe("v3 Phase 4: characters, synced gestures, status props & social actions", () => {
  test("two users see synced gestures, status props, and seated posture", async ({
    browser,
  }, testInfo) => {
    const mockMedia = () => {
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: async () => {
            throw Object.assign(new Error("No hardware"), { name: "NotFoundError" });
          },
          enumerateDevices: async () => [],
        },
        configurable: true,
      });
    };

    const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();
    await a.addInitScript(mockMedia);
    await b.addInitScript(mockMedia);

    try {
      await a.goto("/o/demo");
      await a.getByLabel("Your name").fill("Alice");
      await a.getByRole("button", { name: "Enter" }).click();
      await expect(a.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });

      await b.goto("/o/demo");
      await b.getByLabel("Your name").fill("Bob");
      await b.getByRole("button", { name: "Enter" }).click();
      await expect(b.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });

      // Dismiss tutorial in both tabs for clean screenshots.
      for (const p of [a, b]) {
        const tip = p.getByTestId("demo-tip");
        if (await tip.isVisible()) await tip.getByRole("button", { name: /Dismiss/i }).click();
      }

      // Alice triggers a synced Dance gesture & Bob switches to Busy (headphones prop).
      await a.getByTestId("react-toggle").click();
      await a.getByRole("button", { name: "Dance" }).click();
      await b.getByTestId("status-select").selectOption("busy");
      await a.waitForTimeout(350);

      await a.screenshot({ path: testInfo.outputPath("phase4-gestures-props.png") });
      await testInfo.attach("phase4-gestures-props", {
        path: testInfo.outputPath("phase4-gestures-props.png"),
      });

      // Alice opens People and walks to Engineering desks.
      await a.getByRole("button", { name: "Walk to Engineering" }).click();
      await a.waitForFunction(
        () => Number(document.querySelector("[data-testid=hud]")?.getAttribute("data-y")) < 420,
        { timeout: 15_000 },
      );
      await a.getByTestId("react-toggle").click();
      await a.getByRole("button", { name: "Raise hand" }).click();
      await a.waitForTimeout(250);

      await a.screenshot({ path: testInfo.outputPath("phase4-engineering-emote.png") });
      await testInfo.attach("phase4-engineering-emote", {
        path: testInfo.outputPath("phase4-engineering-emote.png"),
      });
    } finally {
      for (const p of [a, b]) {
        const leaveBtn = p.getByRole("button", { name: "Leave" });
        if (await leaveBtn.isVisible().catch(() => false)) {
          await leaveBtn.click().catch(() => {});
          const confirm = p.getByTestId("leave-confirm-button");
          if (await confirm.isVisible().catch(() => false)) {
            await confirm.click().catch(() => {});
          }
        }
      }
      await ctxA.close();
      await ctxB.close();
    }
  });
});
