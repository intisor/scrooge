import { describe, expect, it } from "vitest";
import { buildCritiquePrompt, sanitizeForFreeTier } from "../src/connectors/llm";
import type { ScroogeVerdict } from "../src/types";

describe("llm connector sanitization & prompt", () => {
  it("redacts emails and long phone numbers before free-tier LLM calls", () => {
    const cleaned = sanitizeForFreeTier("Sent to customer@example.com with phone 08031234567.");
    expect(cleaned).not.toContain("customer@example.com");
    expect(cleaned).not.toContain("08031234567");
    expect(cleaned).toContain("[redacted-email]");
    expect(cleaned).toContain("[redacted-number]");
  });

  it("includes deterministic score, findings, and repeat sins without em dashes", () => {
    const verdict: ScroogeVerdict = {
      runId: "run-llm-1",
      timestamp: "2026-12-26T00:00:00.000Z",
      targetUrl: "http://127.0.0.1:4173",
      mode: "local",
      baselineCheckpointId: "local-baseline-v1",
      restoresExecuted: 3,
      score: 0,
      tier: "KRAMPUS",
      summaryLine: "Hostile cold logic.",
      personas: [],
      findings: [
        {
          code: "RAW_SERVER_ERROR_LEAKED",
          persona: "gremlin",
          severity: "high",
          title: "Raw server error leaked",
          evidence: "SQLITE_MISMATCH for user@example.com",
          recommendation: "Return typed 422.",
          penaltyPoints: 25
        }
      ],
      repeatSins: [
        {
          findingCode: "RAW_SERVER_ERROR_LEAKED",
          previousCount: 2,
          lastSeenAt: "2026-12-25T00:00:00.000Z"
        }
      ],
      connectorsUsed: { github: "skipped", pinecone: "sent", discord: "skipped" }
    };

    const prompt = buildCritiquePrompt(verdict);
    expect(prompt).toContain("0/100 (KRAMPUS)");
    expect(prompt).toContain("RAW_SERVER_ERROR_LEAKED: seen 2x before");
    expect(prompt).toContain("[redacted-email]");
    expect(prompt).not.toContain("\u2014");
  });
});
