import fs from "node:fs";
import path from "node:path";
import type { ScroogeVerdict } from "../types";
import { discoverConnector, logConnectorFallback, saveConnectorPayload } from "./gateway";

export interface DeepgramRoastInput {
  verdict: ScroogeVerdict;
  runDir: string;
  artifactsDir: string;
  scriptOverride?: string;
}

export interface DeepgramRoastResult {
  status: "sent" | "skipped" | "mocked";
  audioPath?: string;
  script: string;
  reason?: string;
}

/**
 * Builds a short Dickensian roast script with zero em dashes.
 */
export function buildRoastScript(verdict: ScroogeVerdict): string {
  const top = verdict.findings
    .slice()
    .sort((a, b) => b.penaltyPoints - a.penaltyPoints)
    .slice(0, 3)
    .map((f) => f.title)
    .join(", ");

  if (verdict.tier === "NICE") {
    return `Well, well. A score of ${verdict.score} out of 100. Nice list approved. Your forms actually respect tired humans. Do not let it go to your head.`;
  }

  const repeatLine =
    verdict.repeatSins.length > 0
      ? ` Worse still, Pinecone remembers ${verdict.repeatSins.length} repeat sins from earlier runs.`
      : "";

  const lead =
    verdict.tier === "KRAMPUS"
      ? `Bah humbug! Verdict: Krampus. Score: ${verdict.score} out of 100.`
      : `Hmph. Verdict: Coal. Score: ${verdict.score} out of 100.`;

  return `${lead} Your app earned coal for: ${top || "hostile cold logic"}.${repeatLine} Fix it before users go straight back to paper notebooks.`;
}

/**
 * Synthesizes Scrooge's spoken verdict via the zero-token Deepgram Sprites connector.
 * Saves verdict.wav to artifacts/<runId>/ and artifacts/latest/verdict.wav.
 */
export async function synthesizeVerdictRoast(
  input: DeepgramRoastInput
): Promise<DeepgramRoastResult> {
  const script = input.scriptOverride?.trim() || buildRoastScript(input.verdict);
  const discovery = await discoverConnector("deepgram");

  if (!discovery.available || !discovery.gatewayUrl) {
    logConnectorFallback("deepgram", discovery);
    saveConnectorPayload(input.artifactsDir, input.runDir, "deepgram", {
      runId: input.verdict.runId,
      model: "aura-2-thalia-en",
      text: script
    });
    return { status: "mocked", script, reason: discovery.reason };
  }

  const url = `${discovery.gatewayUrl.replace(/\/+$/, "")}/v1/speak?model=aura-2-thalia-en&encoding=linear16&container=wav`;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: script }),
      signal: AbortSignal.timeout(25_000)
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      logConnectorFallback("deepgram", {
        available: false,
        reason: `TTS failed (HTTP ${response.status}): ${errText.slice(0, 200)}`
      });
      saveConnectorPayload(input.artifactsDir, input.runDir, "deepgram", {
        runId: input.verdict.runId,
        model: "aura-2-thalia-en",
        text: script
      });
      return { status: "mocked", script, reason: `HTTP ${response.status}` };
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    const runWav = path.join(input.runDir, "verdict.wav");
    const latestWav = path.join(path.resolve(input.artifactsDir), "latest", "verdict.wav");
    fs.mkdirSync(path.dirname(runWav), { recursive: true });
    fs.mkdirSync(path.dirname(latestWav), { recursive: true });
    fs.writeFileSync(runWav, bytes);
    fs.writeFileSync(latestWav, bytes);

    return {
      status: "sent",
      audioPath: `${input.verdict.runId}/verdict.wav`,
      script
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    logConnectorFallback("deepgram", { available: false, reason: msg });
    saveConnectorPayload(input.artifactsDir, input.runDir, "deepgram", {
      runId: input.verdict.runId,
      model: "aura-2-thalia-en",
      text: script
    });
    return { status: "mocked", script, reason: msg };
  }
}
