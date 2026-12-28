import type { ScroogeVerdict } from "../types";
import { discoverConnector, logConnectorFallback } from "./gateway";

export interface AiCritiqueResult {
  status: "sent" | "skipped" | "mocked";
  critique?: string;
  roastScript?: string;
  reason?: string;
}

/**
 * Strips potential PII / email addresses before sending finding summaries to a
 * free-tier LLM connector (Google AI Studio free tier trains on prompts).
 */
export function sanitizeForFreeTier(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/\b\d{10,15}\b/g, "[redacted-number]");
}

/**
 * Builds a concise, sanitized prompt describing the deterministic audit results.
 * Never asks the LLM to change the score or invent findings.
 */
export function buildCritiquePrompt(verdict: ScroogeVerdict): string {
  const findings = verdict.findings
    .slice(0, 6)
    .map((f) => `- [${f.severity}] ${f.title}: ${sanitizeForFreeTier(f.evidence)}`)
    .join("\n");
  const repeats = verdict.repeatSins
    .slice(0, 6)
    .map((r) => `- ${r.findingCode}: seen ${r.previousCount}x before`)
    .join("\n");

  return [
    "You are Scrooge, a sharp, funny, practical senior engineer auditing human-fault tolerance.",
    "Respond strictly as JSON with keys `roastScript` and `critique`.",
    "- `roastScript`: 2 punchy sentences (max 45 words) to read aloud via TTS. No markdown, no emojis, no em dashes.",
    "- `critique`: 2 concise sentences explaining the single highest-impact engineering fix for this run. No em dashes.",
    `Target: ${verdict.targetUrl}`,
    `Score: ${verdict.score}/100 (${verdict.tier})`,
    `Findings:\n${findings || "- None (clean run)"}`,
    `Repeat sins:\n${repeats || "- None"}`
  ].join("\n");
}

function parseJsonResponse(raw: string): { roastScript?: string; critique?: string } {
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  const parsed = JSON.parse(cleaned) as { roastScript?: unknown; critique?: unknown };
  const stripEmDash = (s: string) => s.replace(/\u2014/g, ", ").trim();
  return {
    roastScript: typeof parsed.roastScript === "string" ? stripEmDash(parsed.roastScript) : undefined,
    critique: typeof parsed.critique === "string" ? stripEmDash(parsed.critique) : undefined
  };
}

/**
 * Generates an optional UX critique and custom Deepgram roast script through
 * Fly.io's zero-token `gemini` Sprites connector. Never overrides score/tier.
 */
export async function generateAiCritique(verdict: ScroogeVerdict): Promise<AiCritiqueResult> {
  const discovery = await discoverConnector("gemini");
  if (!discovery.available || !discovery.gatewayUrl) {
    logConnectorFallback("gemini", discovery);
    return { status: "skipped", reason: discovery.reason };
  }

  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const base = discovery.gatewayUrl.replace(/\/+$/, "");
  const url = `${base}/v1beta/models/${model}:generateContent`;

  try {
    const response = await fetch(url, {
      method: "POST",
      // Zero Authorization/API-key header: Fly.io gateway injects credentials.
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: buildCritiquePrompt(verdict) }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.4,
          maxOutputTokens: 256
        }
      }),
      signal: AbortSignal.timeout(15_000)
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      return { status: "mocked", reason: `Gemini HTTP ${response.status}: ${errText.slice(0, 160)}` };
    }

    const body = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = body.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!text) return { status: "mocked", reason: "Empty Gemini response." };

    const parsed = parseJsonResponse(text);
    return {
      status: "sent",
      critique: parsed.critique,
      roastScript: parsed.roastScript
    };
  } catch (error) {
    return {
      status: "mocked",
      reason: error instanceof Error ? error.message : String(error)
    };
  }
}
