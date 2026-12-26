import { chromium } from "playwright";
import { classifyCoercion } from "../analysis/entropy";
import { RUBRIC } from "../analysis/scorer";
import type { FindingCode, FrictionFinding, PersonaId } from "../types";
import type { PersonaRunner } from "./index";

export function makeFinding(
  code: FindingCode,
  persona: PersonaId,
  evidence: string,
  recommendation: string
): FrictionFinding {
  const rubric = RUBRIC[code];
  return {
    code,
    persona,
    severity: rubric.severity,
    title: rubric.label,
    evidence,
    recommendation,
    penaltyPoints: rubric.penaltyPoints
  };
}

async function isVisible(page: import("playwright").Page, selector: string): Promise<boolean> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) return false;
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && el.offsetParent !== null && (el.textContent ?? "").trim().length > 0;
  }, selector);
}

/**
 * Persona 1: The "0000" Bypass Gremlin.
 * Types an unfinished email, submits a dummy phone, then rebels against the amount schema.
 */
export const runGremlin: PersonaRunner = async ({ targetUrl, screenshotPath }) => {
  const startedAt = Date.now();
  const findings: FrictionFinding[] = [];
  let browser: import("playwright").Browser | undefined;

  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);

    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });

    // Trap 1: mid-typing validation shames the user after 3 characters.
    const emailField = page.locator("#email");
    await emailField.click();
    await emailField.pressSequentially("int", { delay: 60 });

    const midTyping = await page.evaluate(() => {
      const email = document.querySelector("#email") as HTMLElement | null;
      const error = document.querySelector("#emailError") as HTMLElement | null;
      const errorStyle = error ? window.getComputedStyle(error) : null;
      const errorVisible = !!error && !!errorStyle && errorStyle.display !== "none" && errorStyle.visibility !== "hidden";
      const visibleAlerts = Array.from(document.querySelectorAll('[role="alert"], .error')).filter((el) => {
        const node = el as HTMLElement;
        const style = window.getComputedStyle(node);
        return style.display !== "none" && style.visibility !== "hidden" && node.offsetParent !== null && (node.textContent ?? "").trim().length > 0;
      });
      return {
        errorVisible,
        errorText: (error?.textContent ?? "").trim(),
        borderColor: email ? window.getComputedStyle(email).borderColor : "",
        alertCount: visibleAlerts.length
      };
    });

    const redBorderShown =
      midTyping.errorVisible ||
      midTyping.alertCount > 0 ||
      /rgb\(255,\s*0,\s*0\)|red/i.test(midTyping.borderColor);

    if (redBorderShown) {
      const evidence = `Typing "int" into #email instantly showed "${midTyping.errorText || "INVALID EMAIL ADDRESS"}" with border-color ${midTyping.borderColor || "red"}.`;
      findings.push(
        makeFinding(
          "RED_BORDER_OF_SHAME",
          "gremlin",
          evidence,
          "Validate the email on blur or submit, or after a 300 to 500 ms debounce. Never flag an address while the user is still typing the first characters."
        )
      );
    }

    // Trap 2: forced as valid to get past the validation wall, then accepted.
    await page.fill("#customerName", "Aunty Bola");
    await page.fill("#email", "bola@example.com");
    await page.fill("#phone", "0000");
    await page.fill("#amount", "5000");

    const [firstResponse] = await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/orders") && res.request().method() === "POST"),
      page.click("#submitBtn")
    ]);
    const firstStatus = firstResponse.status();
    const coercion = classifyCoercion("0000", true);

    if (firstStatus === 201 && coercion.coerced) {
      findings.push(
        makeFinding(
          "COERCED_DUMMY_ACCEPTED",
          "gremlin",
          `Phone "0000" was accepted with HTTP ${firstStatus} and no warning or draft escape hatch. Entropy ${coercion.entropy.toFixed(2)}: ${coercion.reason}`,
          "Add format-aware validation (digit count and pattern) with a helpful hint, plus an explicit save-draft path so users are not forced to invent dummy values."
        )
      );
    }

    // Trap 5: schema rebellion leaks a raw server error.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.fill("#customerName", "Aunty Bola");
    await page.fill("#email", "bola@example.com");
    await page.fill("#phone", "08031234567");
    await page.fill("#amount", "Aunty Bola (owes 5k)");

    const [secondResponse] = await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/orders") && res.request().method() === "POST"),
      page.click("#submitBtn")
    ]);
    const secondStatus = secondResponse.status();
    await page.waitForTimeout(200);

    const serverErrorText = await page.evaluate(() => {
      const el = document.querySelector("#serverError") as HTMLElement | null;
      if (!el) return "";
      const style = window.getComputedStyle(el);
      return style.display === "none" ? "" : (el.textContent ?? "").trim();
    });

    const leaked =
      secondStatus >= 500 ||
      /InternalServerError|SQLITE|stack/i.test(serverErrorText);

    if (leaked) {
      const snippet = serverErrorText.slice(0, 180) || `HTTP ${secondStatus}`;
      findings.push(
        makeFinding(
          "RAW_SERVER_ERROR_LEAKED",
          "gremlin",
          `Submitting amount "Aunty Bola (owes 5k)" returned HTTP ${secondStatus} and rendered: "${snippet}"`,
          "Validate the amount schema at the API boundary, return a typed 422 JSON error, and show a friendly message with a support code. Keep stack traces server-side only."
        )
      );
    }

    // Show both the red border and the raw error in the evidence screenshot.
    try {
      if (await isVisible(page, "#emailError")) {
        // already visible from mid-typing state
      } else {
        await page.fill("#email", "");
        await page.locator("#email").pressSequentially("int", { delay: 40 });
      }
    } catch {
      // best effort for the screenshot
    }

    await page.screenshot({ path: screenshotPath, fullPage: true });
    await context.close();
  } catch (error) {
    console.error("[gremlin] persona error:", error);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
  }

  const durationMs = Date.now() - startedAt;
  return {
    persona: "gremlin",
    displayName: "The 0000 Bypass Gremlin",
    durationMs,
    passed: findings.length === 0,
    findings
  };
};
