export type PersonaId = "gremlin" | "doubleclicker" | "abandoner";

export type Severity = "critical" | "high" | "medium" | "low";

export type VerdictTier = "NICE" | "COAL" | "KRAMPUS";

export type FindingCode =
  | "RED_BORDER_OF_SHAME"       // Error shown mid-typing (< 4 chars)
  | "COERCED_DUMMY_ACCEPTED"    // App accepted "0000" / "asdf" to bypass strict required field
  | "RAW_SERVER_ERROR_LEAKED"   // 500 or raw stack trace/JSON error surfaced to user
  | "DUPLICATE_WRITE_ON_RETRY"  // Double/triple click on slow 3G created duplicate DB rows
  | "VOID_STATE_ON_SUBMIT"      // No loading/disabled state during >1s network submit
  | "DRAFT_WIPED_ON_RELOAD";    // Refreshing mid-form wiped all user input silently

export interface FrictionFinding {
  code: FindingCode;
  persona: PersonaId;
  severity: Severity;
  title: string;
  evidence: string;             // Concrete observed DOM text, HTTP status, or row count
  recommendation: string;       // Concrete PLSE architectural fix
  penaltyPoints: number;        // Deducted from 100
  screenshotPath?: string;      // Relative path in artifacts/<runId>/
}

export interface PersonaReport {
  persona: PersonaId;
  displayName: string;
  durationMs: number;
  passed: boolean;
  findings: FrictionFinding[];
  screenshotPath?: string;
}

export interface RepeatSinMatch {
  findingCode: FindingCode;
  previousCount: number;
  lastSeenAt: string;
}

export interface ScroogeVerdict {
  runId: string;
  timestamp: string;
  targetUrl: string;
  repo?: string;
  prNumber?: number;
  mode: "sprite" | "local";
  baselineCheckpointId: string;
  restoresExecuted: number;
  score: number;                // 0..100
  tier: VerdictTier;            // >=80 NICE, 45..79 COAL, <45 KRAMPUS
  summaryLine: string;
  personas: PersonaReport[];
  findings: FrictionFinding[];
  repeatSins: RepeatSinMatch[];
  connectorsUsed: {
    github: "sent" | "skipped" | "mocked";
    pinecone: "sent" | "skipped" | "mocked";
    discord: "sent" | "skipped" | "mocked";
    box?: "sent" | "skipped" | "mocked";
    deepgram?: "sent" | "skipped" | "mocked";
    gemini?: "sent" | "skipped" | "mocked";
  };
  aiCritique?: string;          // Optional LLM-generated UX critique (never overrides score)
  voiceRoastPath?: string;      // Relative path in artifacts/ (e.g. <runId>/verdict.wav)
  boxFolderId?: string;         // Archived evidence folder ID in Box
}

export interface RunConfig {
  targetUrl: string;            // Default: http://127.0.0.1:4173
  mode: "sprite" | "local";
  artifactsDir: string;         // Default: ./artifacts
  repo?: string;                // e.g. "intisor/scrooge"
  prNumber?: number;
  startDemoShop?: boolean;      // True for `scrooge demo`
  targetSprite?: string;        // Separate Sprite that hosts the target app (sprite mode)
}
