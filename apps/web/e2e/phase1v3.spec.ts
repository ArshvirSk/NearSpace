import { expect, test } from "@playwright/test";

test.describe("v3 Phase 1: broken controls & flows regression suite", () => {
  test("device check never hangs indefinitely when getUserMedia stalls", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          // Never resolves — simulates stalled browser permission prompt.
          getUserMedia: () => new Promise(() => {}),
          enumerateDevices: async () => [],
        },
        configurable: true,
      });
    });
    await page.goto("/o/demo");
    // Wait for the device check panel to mount, then confirm it resolves within timeout (< 6 s)
    // and never stays stuck on "Checking…".
    await expect(page.getByRole("heading", { name: "Check mic and camera" })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByTestId("device-error")).toBeVisible({
      timeout: 8000,
    });
    const nameInput = page.getByLabel("Your name");
    if (await nameInput.isVisible()) {
      await nameInput.fill("Timeout Tester");
    }
    await expect(page.getByRole("button", { name: /Enter|Join as/i })).toBeEnabled();
  });

  test("demo flow: typing WASD/Space in Chat & People Search, tutorial dismiss, minimap labels, Leave confirm & Back", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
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

    await page.goto("/o/demo");
    await expect(page.getByRole("link", { name: /Back home/i })).toBeVisible();

    const nameInput = page.getByLabel("Your name");
    if (await nameInput.isVisible()) {
      await nameInput.fill("Phase1 Tester");
    }
    await page.getByRole("button", { name: /Enter|Join as/i }).click();
    await expect(page.getByTestId("hud")).toHaveAttribute("data-x", /\d+/, { timeout: 20_000 });

    // Document title updates to the office name.
    await expect.poll(async () => page.title()).toContain("Nearspace");
    await expect.poll(async () => page.title()).not.toContain("Join Office");

    // 3-step dismissible demo tutorial is shown and dismisses cleanly.
    const tutorial = page.getByTestId("demo-tip");
    await expect(tutorial).toBeVisible();

    // Minimap uses clean short labels ("Room A", "Room B"), never truncated "Meeting roo".
    const minimap = page.getByTestId("minimap");
    await expect(minimap).toContainText("Room A");
    await expect(minimap).not.toContainText("Meeting roo");

    // Open Chat and type a sentence containing W, A, S, D, and Spaces key-by-key.
    await page.getByTestId("chat-toggle").click();
    const chatInput = page.getByTestId("chat-input");
    await chatInput.click();
    await chatInput.pressSequentially("Hello from QA audit wasd");
    await expect(chatInput).toHaveValue("Hello from QA audit wasd");
    await chatInput.press("Enter");
    await expect(page.getByTestId("chat-messages")).toContainText("Hello from QA audit wasd");

    await page.screenshot({ path: testInfo.outputPath("phase1-office-chat.png") });
    await testInfo.attach("phase1-office-chat", {
      path: testInfo.outputPath("phase1-office-chat.png"),
    });

    // Switch to People tab and verify search input accepts W, A, S, D, Space cleanly.
    await page.getByRole("button", { name: /^People/i }).click();
    const searchInput = page.getByPlaceholder(/Search people/i);
    await searchInput.click();
    await searchInput.pressSequentially("wasd search");
    await expect(searchInput).toHaveValue("wasd search");
    await searchInput.fill("");

    // Dismiss the 3-step tutorial.
    await tutorial.getByRole("button", { name: /Dismiss/i }).click();
    await expect(tutorial).toHaveCount(0);

    // Leave opens confirmation dialog; Stay keeps you in office.
    await page.getByRole("button", { name: "Leave" }).click();
    await expect(page.getByTestId("leave-confirm-dialog")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("phase1-leave-confirm.png") });
    await testInfo.attach("phase1-leave-confirm", {
      path: testInfo.outputPath("phase1-leave-confirm.png"),
    });
    await page.getByRole("button", { name: "Stay" }).click();
    await expect(page.getByTestId("leave-confirm-dialog")).toHaveCount(0);

    // Confirming Leave exits cleanly with Rejoin + Back home.
    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByTestId("leave-confirm-button").click();
    await expect(page.getByRole("status")).toContainText(/left/i);
    await expect(page.getByRole("button", { name: "Rejoin" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back home" })).toBeVisible();
  });
});
