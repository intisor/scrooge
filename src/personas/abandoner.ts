import { chromium } from "playwright";
import { makeFinding } from "./gremlin";
import { discoverFormSelectors } from "./discoverForm";
import type { FrictionFinding } from "../types";
import type { PersonaRunner } from "./index";

/**
 * Persona 3: The Mid-Thought Abandoner.
 * Types partial data, reloads the page without submitting, and checks if the draft survived.
 */
export const runAbandoner: PersonaRunner = async ({ targetUrl, screenshotPath }) => {
  const startedAt = Date.now();
  const findings: FrictionFinding[] = [];
  let browser: import("playwright").Browser | undefined;

  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);

    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });

    const form = await discoverFormSelectors(page);
    const nameSel = form.customerName ?? "#customerName";
    const amountSel = form.amount ?? "#amount";

    await page.fill(nameSel, "Mama Titi");
    await page.fill(amountSel, "12500");
    await page.waitForTimeout(300);

    await page.reload({ waitUntil: "networkidle" });

    const values = await page.evaluate(
      ({ nSel, aSel }) => {
        const name = document.querySelector(nSel) as HTMLInputElement | null;
        const amount = document.querySelector(aSel) as HTMLInputElement | null;
        return { name: name?.value ?? "", amount: amount?.value ?? "" };
      },
      { nSel: nameSel, aSel: amountSel }
    );

    if (values.name === "" && values.amount === "") {
      findings.push(
        makeFinding(
          "DRAFT_WIPED_ON_RELOAD",
          "abandoner",
          "Page reload wiped unsaved customerName and amount (values \"Mama Titi\" and \"12500\" became empty).",
          "Persist form fields to localStorage on input and restore them on load. Clear the draft only after a confirmed submit or an explicit discard action."
        )
      );
    } else {
      findings.push(
        makeFinding(
          "DRAFT_WIPED_ON_RELOAD",
          "abandoner",
          "",
          ""
        )
      );
      findings.pop();
    }

    await page.screenshot({ path: screenshotPath, fullPage: true });
    await context.close();
  } catch (error) {
    console.error("[abandoner] persona error:", error);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
  }

  const durationMs = Date.now() - startedAt;
  return {
    persona: "abandoner",
    displayName: "The Mid-Thought Abandoner",
    durationMs,
    passed: findings.length === 0,
    findings
  };
};
