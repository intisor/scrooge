import { chromium } from "playwright";
import { makeFinding } from "./gremlin";
import type { FrictionFinding } from "../types";
import type { PersonaRunner } from "./index";

async function orderCount(page: import("playwright").Page, baseUrl: string): Promise<number> {
  try {
    const response = await page.context().request.get(`${baseUrl}/api/orders`, { timeout: 5000 });
    if (!response.ok()) return 0;
    const data = (await response.json()) as { count?: number };
    return typeof data.count === "number" ? data.count : 0;
  } catch {
    return 0;
  }
}

/**
 * Persona 2: The 3G Double-Clicker.
 * Throttles the network, double/triple clicks submit, and looks for void state and duplicate rows.
 */
export const runDoubleClicker: PersonaRunner = async ({ targetUrl, screenshotPath }) => {
  const startedAt = Date.now();
  const findings: FrictionFinding[] = [];
  let browser: import("playwright").Browser | undefined;
  const baseUrl = targetUrl.replace(/\/+$/, "");

  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);

    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });

    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 600,
      downloadThroughput: 50_000,
      uploadThroughput: 20_000
    });

    const beforeCount = await orderCount(page, baseUrl);

    await page.fill("#customerName", "Chidi Okafor");
    await page.fill("#email", "chidi@example.com");
    await page.fill("#phone", "08031234567");
    await page.fill("#amount", "15000");

    const beforeButton = await page.evaluate(() => {
      const btn = document.querySelector("#submitBtn") as HTMLButtonElement | null;
      return {
        disabled: !!btn?.disabled,
        text: (btn?.textContent ?? "").trim(),
        ariaBusy: btn?.getAttribute("aria-busy") ?? null
      };
    });

    // Three impatient clicks, 150 ms apart. Use force:true on retries so a
    // properly disabled button does not make Playwright wait 10s until the
    // first order settles and accidentally submit a second separate order.
    await page.click("#submitBtn");
    await page.waitForTimeout(150);
    await page.click("#submitBtn", { force: true }).catch(() => undefined);
    await page.waitForTimeout(150);
    await page.click("#submitBtn", { force: true }).catch(() => undefined);

    const afterClickState = await page.evaluate(() => {
      const btn = document.querySelector("#submitBtn") as HTMLButtonElement | null;
      return {
        disabled: !!btn?.disabled,
        text: (btn?.textContent ?? "").trim(),
        ariaBusy: btn?.getAttribute("aria-busy") ?? null
      };
    });

    const hasFeedback =
      afterClickState.disabled ||
      afterClickState.ariaBusy === "true" ||
      (afterClickState.text.length > 0 && afterClickState.text !== beforeButton.text);

    if (!hasFeedback) {
      findings.push(
        makeFinding(
          "VOID_STATE_ON_SUBMIT",
          "doubleclicker",
          `After click 1 the button stayed enabled and kept the label "${afterClickState.text || "Place order"}" for the whole 1200 ms+ request.`,
          "Disable the submit button or show a saving state immediately on submit, set aria-busy, and re-enable only after the request settles."
        )
      );
    }

    // Wait for in-flight throttled requests to settle.
    await page.waitForTimeout(5500);
    const afterCount = await orderCount(page, baseUrl);
    const created = afterCount - beforeCount;

    if (created > 1) {
      findings.push(
        makeFinding(
          "DUPLICATE_WRITE_ON_RETRY",
          "doubleclicker",
          `3 clicks created ${created} duplicate orders (before ${beforeCount}, after ${afterCount}) on throttled 3G.`,
          "Require an Idempotency-Key header generated per form session, enforce a unique constraint on that key, and return the first result for retries."
        )
      );
    }

    await page.screenshot({ path: screenshotPath, fullPage: true });
    await context.close();
  } catch (error) {
    console.error("[doubleclicker] persona error:", error);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
  }

  const durationMs = Date.now() - startedAt;
  return {
    persona: "doubleclicker",
    displayName: "The 3G Double-Clicker",
    durationMs,
    passed: findings.length === 0,
    findings
  };
};
