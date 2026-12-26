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

/**
 * Posts the Naughty/Nice audit as a PR comment through the GitHub connector.
 * The gateway injects the credential, so no Authorization header is sent here.
 */
export async function postGitHubAudit(input: GitHubAuditInput): Promise<ConnectorResult> {
  const { repo, prNumber, runId } = input.verdict;

  if (!repo || !prNumber) {
    return { status: "skipped", reason: "repo and prNumber are not set." };
  }

  const discovery = await discoverConnector("github");
  const payload = {
    repo,
    prNumber,
    issueNumber: prNumber,
    body: input.markdown
  };

  if (!discovery.available || !discovery.gatewayUrl) {
    logConnectorFallback("github", discovery);
    saveConnectorPayload(input.artifactsDir, input.runDir, "github", { runId, ...payload });
    return { status: "mocked", reason: discovery.reason };
  }

  const gatewayUrl = discovery.gatewayUrl;
  const result = await postToGateway(
    gatewayUrl,
    `repos/${repo}/issues/${prNumber}/comments`,
    { body: input.markdown }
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
