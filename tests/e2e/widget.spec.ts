import { expect, test, type Page } from "@playwright/test";

/**
 * The widget lives in a closed shadow root, so tests reach it through the public
 * window.__MAHAVIR_CHAT_WIDGET__ API, accessibility roles and the iframe itself, which is
 * how assistive technology and host developers interact with it too.
 */

const APP_ORIGIN = "http://localhost:3000";

async function hostCount(page: Page) {
  return page.locator("[data-mahavir-chat]").count();
}

async function waitForWidget(page: Page) {
  await page.waitForFunction(() =>
    Boolean((window as unknown as Record<string, unknown>).__MAHAVIR_CHAT_WIDGET__),
  );
  await expect(page.locator("[data-mahavir-chat]")).toHaveCount(1);
}

test.describe("embeddable widget on an independent host site", () => {
  test("shows a launcher without loading the chat until opened", async ({ page }) => {
    const embedRequests: string[] = [];
    page.on("request", (r) => {
      if (r.url().startsWith(`${APP_ORIGIN}/embed/`)) embedRequests.push(r.url());
    });
    await page.goto("/");
    await waitForWidget(page);
    await expect(page.getByRole("button", { name: "Chat with us" })).toBeVisible();
    await page.waitForTimeout(500);
    expect(embedRequests).toHaveLength(0); // lazy: no iframe yet
  });

  test("opens the chat iframe, receives the ready handshake and shows mock-mode labelling", async ({
    page,
  }) => {
    await page.goto("/");
    await waitForWidget(page);
    const launcher = page.getByRole("button", { name: "Chat with us" });
    await launcher.click();
    await expect(launcher)
      .toHaveAttribute("aria-expanded", "true")
      .catch(async () => {
        // On narrow screens the launcher is hidden while the full-screen panel is open.
        expect(page.viewportSize()!.width).toBeLessThanOrEqual(640);
      });

    const frame = page.frameLocator('iframe[title="Chat with us"]');
    await expect(frame.getByText("Development mock mode")).toBeVisible();
    await expect(frame.getByText("local integration demo")).toBeVisible();
    // Loading overlay disappears once the iframe has sent its origin-checked "ready" message.
    await expect(page.getByRole("alert")).toBeHidden();
  });

  test("closes from inside the iframe and returns focus to the launcher", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/");
    await waitForWidget(page);
    const launcher = page.getByRole("button", { name: "Chat with us" });
    await launcher.click();
    const frame = page.frameLocator('iframe[title="Chat with us"]');
    await expect(frame.getByText("Development mock mode")).toBeVisible();
    await expect(page.getByRole("alert")).toBeHidden(); // ready handshake received
    await frame.getByRole("button", { name: "Close chat" }).click();
    await expect(page.locator('iframe[title="Chat with us"]')).toBeHidden();
    await expect(launcher).toBeVisible();
    await expect(launcher).toHaveAttribute("aria-expanded", "false");
    if (!isMobile) await expect(launcher).toBeFocused();
  });

  test("Escape closes the panel and the conversation iframe is kept for reopening", async ({
    page,
  }) => {
    await page.goto("/");
    await waitForWidget(page);
    const launcher = page.getByRole("button", { name: "Chat with us" });
    await launcher.click();
    const frame = page.frameLocator('iframe[title="Chat with us"]');
    await expect(frame.getByText("Development mock mode")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator('iframe[title="Chat with us"]')).toBeHidden();
    await page.evaluate(() =>
      (
        window as unknown as { __MAHAVIR_CHAT_WIDGET__: { open(): void } }
      ).__MAHAVIR_CHAT_WIDGET__.open(),
    );
    await expect(page.locator('iframe[title="Chat with us"]')).toBeVisible();
    await expect(page.locator('iframe[title="Chat with us"]')).toHaveCount(1);
  });

  test("ignores a duplicate script tag and survives SPA navigation", async ({ page }) => {
    await page.goto("/spa.html");
    await waitForWidget(page);
    await page.getByRole("button", { name: "Go to /projects" }).click();
    await expect(page).toHaveURL(/\/projects$/);
    await page.getByRole("button", { name: "Go to /contact" }).click();
    expect(await hostCount(page)).toBe(1);
    await expect(page.getByRole("button", { name: "Chat with us" })).toBeVisible();
  });

  test("uses the full screen on phones", async ({ page, isMobile }) => {
    test.skip(!isMobile, "mobile layout only");
    await page.goto("/");
    await waitForWidget(page);
    await page.getByRole("button", { name: "Chat with us" }).click();
    const box = await page.locator('iframe[title="Chat with us"]').boundingBox();
    const viewport = page.viewportSize()!;
    expect(box!.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(box!.height).toBeGreaterThanOrEqual(viewport.height - 1);
  });

  test("shows a retry message when the chat cannot load", async ({
    page,
    isMobile,
    browserName,
  }) => {
    test.skip(isMobile || browserName !== "chromium", "one browser is enough for this slow test");
    test.setTimeout(40_000);
    await page.route(`${APP_ORIGIN}/embed/**`, (route) => route.abort());
    await page.goto("/");
    await waitForWidget(page);
    await page.getByRole("button", { name: "Chat with us" }).click();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({
      timeout: 20_000,
    });
  });
});

test.describe("embedding restrictions", () => {
  test("an unapproved origin cannot frame a site's chat (frame-ancestors)", async ({ page }) => {
    // The demo host (localhost:4000) is not an allowed origin for mahavir-main.
    await page.goto("/");
    const response = await page.request.get(`${APP_ORIGIN}/embed/mahavir-main`);
    expect(response.headers()["content-security-policy"]).toContain(
      "frame-ancestors https://mahavirgroupindia.com https://www.mahavirgroupindia.com",
    );
    await page.evaluate((src) => {
      const f = document.createElement("iframe");
      f.id = "probe";
      f.src = src;
      document.body.appendChild(f);
    }, `${APP_ORIGIN}/embed/mahavir-main`);
    await page.waitForTimeout(1500);
    const frame = page.frame({ url: /\/embed\/mahavir-main/ });
    const text = frame
      ? await frame.evaluate(() => document.body?.innerText ?? "").catch(() => "")
      : "";
    expect(text).not.toContain("Mahavir Group's virtual assistant");
  });

  test("unknown sites return 404 and are never framable", async ({ page }) => {
    const response = await page.request.get(`${APP_ORIGIN}/embed/does-not-exist`);
    expect(response.status()).toBe(404);
    expect(response.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  });

  test("the public loader contains no secrets", async ({ page }) => {
    const body = await (await page.request.get(`${APP_ORIGIN}/widget.js`)).text();
    expect(body).not.toMatch(/sk-|sb_secret|SUPABASE_SECRET|OPENAI_API_KEY|service_role/i);
  });
});

test("keeps the whole panel inside the viewport when the launcher is raised", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "desktop layout only");
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto("/"); // demo raises the launcher with data-offset-y="96"
  await page.waitForFunction(() =>
    Boolean((window as unknown as Record<string, unknown>).__MAHAVIR_CHAT_WIDGET__),
  );
  await page.getByRole("button", { name: "Chat with us" }).click();
  const box = await page.locator('iframe[title="Chat with us"]').boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(640);
});
