import fs from "node:fs";
import path from "node:path";
import { runCommand } from "../util/process";

// Non-secret override used by tests and local gateway stubs.
function spriteEnvBin(): string {
  return process.env.SPRITE_ENV_BIN || "sprite-env";
}

export type ConnectorProvider = "github" | "pinecone" | "discord" | "box" | "deepgram" | "gemini" | "workos";

export interface ConnectorDiscovery {
  available: boolean;
  gatewayUrl?: string;
  reason?: string;
  setupLink?: string;
}

/**
 * Discovers a Fly.io Sprites Connector gateway URL through `sprite-env`.
 * No API tokens or OAuth secrets are ever read from the Sprite environment.
 */
export async function discoverConnector(provider: ConnectorProvider): Promise<ConnectorDiscovery> {
  try {
    const { stdout, stderr } = await runCommand(
      spriteEnvBin(),
      ["connectors", "find", provider],
      3000
    );
    const output = `${stdout}\n${stderr}`.trim();
    // Real Fly.io `sprite-env connectors find` returns JSON with `match` and `connector.gateway_base_url`.
    try {
      const parsed = JSON.parse(stdout.trim()) as {
        match?: string;
        connector?: { gateway_base_url?: string; setup_url?: string };
      };
      if (parsed && typeof parsed === "object" && ("match" in parsed || "connector" in parsed)) {
        if (parsed.match === "connected" && parsed.connector?.gateway_base_url) {
          return {
            available: true,
            gatewayUrl: parsed.connector.gateway_base_url.replace(/\/+$/, "")
          };
        }
        return {
          available: false,
          reason: `Connector ${provider} is not attached (match: ${parsed.match ?? "unknown"}).`,
          setupLink: parsed.connector?.setup_url
        };
      }
    } catch {
      // Plain-text output (used by local test stubs) falls through to URL extraction below.
    }
    const urlMatch = output.match(/https?:\/\/[^\s"'<>]+/);
    if (urlMatch) {
      return { available: true, gatewayUrl: urlMatch[0].replace(/[.,;]+$/, "") };
    }
    return {
      available: false,
      reason: `sprite-env returned no gateway URL for ${provider}.`
    };
  } catch (error) {
    const err = error as {
      code?: string | number;
      killed?: boolean;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    const output = `${err.stdout ?? ""}\n${err.stderr ?? ""}\n${err.message ?? ""}`.trim();
    const linkMatch = output.match(/https?:\/\/[^\s"'<>]+/);
    const reason =
      err.code === "ENOENT"
        ? "sprite-env CLI not found (not running inside a Fly.io Sprite)."
        : err.killed
          ? "sprite-env connectors lookup timed out after 3s."
          : output.slice(0, 300) || "Connector not available.";

    return {
      available: false,
      reason,
      setupLink: linkMatch?.[0]?.replace(/[.,;]+$/, "")
    };
  }
}

export function logConnectorFallback(provider: ConnectorProvider, discovery: ConnectorDiscovery): void {
  console.log(
    `[connectors] ${provider}: no connector gateway attached. ${discovery.reason ?? ""}`.trim()
  );
  if (discovery.setupLink) {
    console.log(`[connectors] ${provider}: attach it here: ${discovery.setupLink}`);
  }
}

/**
 * Saves the exact connector payload locally so runs degrade cleanly without
 * secrets. Writes to artifacts/<runId>/<provider>-payload.json and
 * artifacts/latest/<provider>.json.
 */
export function saveConnectorPayload(
  artifactsDir: string,
  runDir: string,
  provider: ConnectorProvider,
  payload: unknown
): string[] {
  const written: string[] = [];
  const serialized = JSON.stringify(payload, null, 2);

  const runPayloadPath = path.join(runDir, `${provider}-payload.json`);
  fs.mkdirSync(path.dirname(runPayloadPath), { recursive: true });
  fs.writeFileSync(runPayloadPath, serialized, "utf8");
  written.push(runPayloadPath);

  const latestDir = path.join(path.resolve(artifactsDir), "latest");
  fs.mkdirSync(latestDir, { recursive: true });
  const latestPayloadPath = path.join(latestDir, `${provider}.json`);
  fs.writeFileSync(latestPayloadPath, serialized, "utf8");
  written.push(latestPayloadPath);

  return written;
}

export async function postToGateway(
  gatewayUrl: string,
  relativePath: string,
  body: unknown,
  timeoutMs = 15_000
): Promise<{ ok: boolean; status: number; text: string }> {
  const url = `${gatewayUrl.replace(/\/+$/, "")}/${relativePath.replace(/^\/+/, "")}`;
  try {
    const response = await fetch(url, {
      method: "POST",
      // Zero Authorization header: the Fly.io Sprites gateway injects credentials.
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const text = await response.text().catch(() => "");
    return { ok: response.ok, status: response.status, text };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      text: error instanceof Error ? error.message : String(error)
    };
  }
}
