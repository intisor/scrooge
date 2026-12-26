import type { ScroogeVerdict } from "../types";
import {
  discoverConnector,
  logConnectorFallback,
  postToGateway,
  saveConnectorPayload
} from "./gateway";
import type { ConnectorResult } from "./github";

export interface DiscordAuditInput {
  verdict: ScroogeVerdict;
  runDir: string;
  artifactsDir: string;
}

const TIER_COLORS: Record<ScroogeVerdict["tier"], number> = {
  NICE: 0x16a34a,
  COAL: 0x6b7280,
  KRAMPUS: 0xdc2626
};

/**
 * Posts a concise festive verdict embed through the Discord connector.
 * Channel routing is handled by the connector policy; no webhook secret is stored.
 */
export async function postDiscordAudit(input: DiscordAuditInput): Promise<ConnectorResult> {
  const { verdict } = input;
  const topFindings = verdict.findings.slice(0, 3);

  const embed = {
    title: `Scrooge Audit: ${verdict.tier} (${verdict.score}/100)`,
    description: verdict.summaryLine,
    color: TIER_COLORS[verdict.tier],
    fields: [
      {
        name: "Target",
        value: verdict.targetUrl,
        inline: false
      },
      ...topFindings.map((finding) => ({
        name: `${finding.severity.toUpperCase()}: ${finding.title}`,
        value: finding.evidence.slice(0, 400) || "No details captured.",
        inline: false
      })),
      {
        name: "Run",
        value: `${verdict.runId} | mode ${verdict.mode} | restores ${verdict.restoresExecuted}`,
        inline: false
      }
    ],
    footer: { text: "Scrooge | 0 secrets in Sprite, gateway-only connectors" },
    timestamp: verdict.timestamp
  };

  const payload = {
    runId: verdict.runId,
    embeds: [embed]
  };

  const discovery = await discoverConnector("discord");
  if (!discovery.available || !discovery.gatewayUrl) {
    logConnectorFallback("discord", discovery);
    saveConnectorPayload(input.artifactsDir, input.runDir, "discord", payload);
    return { status: "mocked", reason: discovery.reason };
  }

  const channel = process.env.DISCORD_CHANNEL_ID || "scrooge-audits";
  const result = await postToGateway(discovery.gatewayUrl, `channels/${channel}/messages`, {
    embeds: [embed]
  });

  if (result.ok) {
    return { status: "sent" };
  }

  logConnectorFallback("discord", {
    available: false,
    reason: `Gateway request failed (HTTP ${result.status}): ${result.text.slice(0, 200)}`
  });
  saveConnectorPayload(input.artifactsDir, input.runDir, "discord", payload);
  return { status: "mocked", reason: `Gateway request failed (HTTP ${result.status}).` };
}
