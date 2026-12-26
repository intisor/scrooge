import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runScrooge } from "../src/runner/orchestrator";
import type { FindingCode, ScroogeVerdict } from "../src/types";

const REQUIRED_FINDINGS: FindingCode[] = [
  "RED_BORDER_OF_SHAME",
  "COERCED_DUMMY_ACCEPTED",
  "RAW_SERVER_ERROR_LEAKED",
  "DUPLICATE_WRITE_ON_RETRY",
  "VOID_STATE_ON_SUBMIT",
  "DRAFT_WIPED_ON_RELOAD"
];

describe("Scrooge end-to-end demo", () => {
  it(
    "catches all 6 Cold Logic traps with 3 restores and a KRAMPUS verdict",
    async () => {
      const artifactsDir = "./artifacts/test-run";
      const verdict: ScroogeVerdict = await runScrooge({
        targetUrl: "http://127.0.0.1:4173",
        mode: "local",
        startDemoShop: true,
        artifactsDir
      });

      expect(verdict.restoresExecuted).toBe(3);
      expect(verdict.tier).toBe("KRAMPUS");
      expect(verdict.score).toBe(0);
      expect(verdict.personas).toHaveLength(3);

      const codes = verdict.findings.map((finding) => finding.code);
      for (const required of REQUIRED_FINDINGS) {
        expect(codes).toContain(required);
      }

      for (const persona of verdict.personas) {
        expect(persona.screenshotPath).toBeTruthy();
        const screenshotFile = path.resolve(artifactsDir, persona.screenshotPath as string);
        expect(fs.existsSync(screenshotFile)).toBe(true);
        expect(fs.statSync(screenshotFile).size).toBeGreaterThan(1024);
      }

      const latestVerdict = path.resolve(artifactsDir, "latest", "verdict.json");
      expect(fs.existsSync(latestVerdict)).toBe(true);
    },
    180_000
  );
});
