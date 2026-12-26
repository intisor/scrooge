import { describe, expect, it } from "vitest";
import { RUBRIC, scoreFindings, tierForScore } from "../src/analysis/scorer";
import type { FindingCode, FrictionFinding, PersonaId } from "../src/types";

function finding(code: FindingCode, persona: PersonaId = "gremlin"): FrictionFinding {
  const entry = RUBRIC[code];
  return {
    code,
    persona,
    severity: entry.severity,
    title: entry.label,
    evidence: "test evidence",
    recommendation: "test recommendation",
    penaltyPoints: entry.penaltyPoints
  };
}

describe("scoreFindings", () => {
  it("gives 100 and NICE for zero findings", () => {
    const result = scoreFindings([]);
    expect(result.score).toBe(100);
    expect(result.tier).toBe("NICE");
  });

  it("gives 70 and COAL for a -30 finding", () => {
    const result = scoreFindings([finding("DUPLICATE_WRITE_ON_RETRY")]);
    expect(result.score).toBe(70);
    expect(result.tier).toBe("COAL");
  });

  it("clamps all 6 findings (raw -110) to 0 and KRAMPUS", () => {
    const allCodes = Object.keys(RUBRIC) as FindingCode[];
    const totalPenalty = allCodes.reduce((sum, code) => sum + RUBRIC[code].penaltyPoints, 0);
    expect(totalPenalty).toBe(110);

    const result = scoreFindings(allCodes.map((code) => finding(code)));
    expect(result.penaltyApplied).toBe(110);
    expect(result.score).toBe(0);
    expect(result.tier).toBe("KRAMPUS");
  });

  it("deduplicates repeated finding codes", () => {
    const result = scoreFindings([
      finding("RED_BORDER_OF_SHAME"),
      finding("RED_BORDER_OF_SHAME", "doubleclicker")
    ]);
    expect(result.uniqueFindings).toHaveLength(1);
    expect(result.score).toBe(90);
  });

  it("does not drop below zero", () => {
    const result = scoreFindings([
      finding("DUPLICATE_WRITE_ON_RETRY"),
      finding("RAW_SERVER_ERROR_LEAKED"),
      finding("DRAFT_WIPED_ON_RELOAD"),
      finding("COERCED_DUMMY_ACCEPTED")
    ]);
    expect(result.score).toBe(10);
    expect(result.tier).toBe("KRAMPUS");
  });
});

describe("tierForScore", () => {
  it("maps boundaries correctly", () => {
    expect(tierForScore(100)).toBe("NICE");
    expect(tierForScore(80)).toBe("NICE");
    expect(tierForScore(79)).toBe("COAL");
    expect(tierForScore(45)).toBe("COAL");
    expect(tierForScore(44)).toBe("KRAMPUS");
    expect(tierForScore(0)).toBe("KRAMPUS");
  });
});
