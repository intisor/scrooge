import type { ScroogeVerdict } from "../types";
import {
  discoverConnector,
  logConnectorFallback,
  postToGateway,
  saveConnectorPayload
} from "./gateway";

export interface GitHubAuditInput {
  verdict: ScroogeVerdict;
  markdown: string;
  runDir: string;
  artifactsDir: string;
}

export interface ConnectorResult {
  status: "sent" | "skipped" | "mocked";
  reason?: string;
}

const PIN_MARKER = "<!-- scrooge-audit -->";

/**
 * Posts (or updates the pinned) Naughty/Nice audit PR comment through the
 * zero-token GitHub Sprites connector. No Authorization header is sent.
 */
export async function postGitHubAudit(input: GitHubAuditInput): Promise<ConnectorResult> {
  const { repo, prNumber, runId } = input.verdict;

  if (!repo || !prNumber) {
    return { status: "skipped", reason: "repo and prNumber are not set." };
  }

  const markedBody = input.markdown.includes(PIN_MARKER)
    ? input.markdown
    : `${PIN_MARKER}\n${input.markdown}`;

  const discovery = await discoverConnector("github");
  const payload = {
    repo,
    prNumber,
    issueNumber: prNumber,
    body: markedBody
  };

  if (!discovery.available || !discovery.gatewayUrl) {
    logConnectorFallback("github", discovery);
    saveConnectorPayload(input.artifactsDir, input.runDir, "github", { runId, ...payload });
    return { status: "mocked", reason: discovery.reason };
  }

  const gatewayUrl = discovery.gatewayUrl;
  const base = gatewayUrl.replace(/\/+$/, "");

  // If a pinned Scrooge comment already exists on this PR and update mode is enabled, patch it in place.
  if (process.env.SCROOGE_PIN_COMMENT === "1") {
    try {
      const listRes = await fetch(`${base}/repos/${repo}/issues/${prNumber}/comments?per_page=100`, {
        signal: AbortSignal.timeout(10_000)
      });
      if (listRes.ok) {
        const comments = (await listRes.json()) as Array<{ id: number; body?: string }>;
        const existing = comments.find((c) => (c.body ?? "").includes(PIN_MARKER));
        if (existing) {
          const patchRes = await fetch(`${base}/repos/${repo}/issues/comments/${existing.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ body: markedBody }),
            signal: AbortSignal.timeout(15_000)
          });
          if (patchRes.ok) return { status: "sent" };
        }
      }
    } catch {
      // Fall through to creating a new comment cleanly.
    }
  }

  const result = await postToGateway(
    gatewayUrl,
    `repos/${repo}/issues/${prNumber}/comments`,
    { body: markedBody }
  );

  if (result.ok) {
    return { status: "sent" };
  }

  logConnectorFallback("github", {
    available: false,
    reason: `Gateway request failed (HTTP ${result.status}): ${result.text.slice(0, 200)}`
  });
  saveConnectorPayload(input.artifactsDir, input.runDir, "github", { runId, ...payload });
  return { status: "mocked", reason: `Gateway request failed (HTTP ${result.status}).` };
}
