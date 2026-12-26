import type { FindingCode, FrictionFinding, Severity, VerdictTier } from "../types";

export interface RubricEntry {
  penaltyPoints: number;
  severity: Severity;
  label: string;
}

export const RUBRIC: Record<FindingCode, RubricEntry> = {
  DUPLICATE_WRITE_ON_RETRY: { penaltyPoints: 30, severity: "critical", label: "Duplicate write on retry" },
  RAW_SERVER_ERROR_LEAKED: { penaltyPoints: 25, severity: "high", label: "Raw server error leaked" },
  DRAFT_WIPED_ON_RELOAD: { penaltyPoints: 20, severity: "high", label: "Draft wiped on reload" },
  COERCED_DUMMY_ACCEPTED: { penaltyPoints: 15, severity: "medium", label: "Coerced dummy accepted" },
  RED_BORDER_OF_SHAME: { penaltyPoints: 10, severity: "medium", label: "Red border of shame" },
  VOID_STATE_ON_SUBMIT: { penaltyPoints: 10, severity: "low", label: "Void state on submit" }
};

export const TIER_SUMMARY: Record<VerdictTier, string> = {
  NICE: "Surprisingly humane. Santa approves.",
  COAL: "Works for robots, punishes tired humans. Lump of coal.",
  KRAMPUS: "Hostile cold logic detected. Users are already back on paper notebooks."
};

export function tierForScore(score: number): VerdictTier {
  if (score >= 80) return "NICE";
  if (score >= 45) return "COAL";
  return "KRAMPUS";
}

export function tierSummary(tier: VerdictTier): string {
  return TIER_SUMMARY[tier];
}

/**
 * Deduplicate findings by code. The first occurrence of a code wins.
 */
export function uniqueFindings(findings: FrictionFinding[]): FrictionFinding[] {
  const seen = new Set<FindingCode>();
  const unique: FrictionFinding[] = [];
  for (const finding of findings) {
    if (seen.has(finding.code)) continue;
    seen.add(finding.code);
    unique.push(finding);
  }
  return unique;
}

export interface ScoreResult {
  score: number;
  tier: VerdictTier;
  summaryLine: string;
  penaltyApplied: number;
  uniqueFindings: FrictionFinding[];
}

export function scoreFindings(findings: FrictionFinding[]): ScoreResult {
  const unique = uniqueFindings(findings);
  const rawPenalty = unique.reduce((total, finding) => {
    const rubricPenalty = RUBRIC[finding.code]?.penaltyPoints;
    const penalty = Number.isFinite(finding.penaltyPoints)
      ? finding.penaltyPoints
      : (rubricPenalty ?? 0);
    return total + Math.max(0, penalty);
  }, 0);

  const score = Math.max(0, Math.min(100, 100 - rawPenalty));
  const tier = tierForScore(score);

  return {
    score,
    tier,
    summaryLine: tierSummary(tier),
    penaltyApplied: rawPenalty,
    uniqueFindings: unique
  };
}
