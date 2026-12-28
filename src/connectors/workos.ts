import crypto from "node:crypto";
import { discoverConnector, postToGateway } from "./gateway";

export interface WorkOsUser {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
}

export interface WorkOsConfig {
  enabled: boolean;
  clientId?: string;
  redirectUri: string;
  gatewayUrl?: string;
  reason?: string;
}

/**
 * Resolves optional WorkOS AuthKit config using the zero-token Sprites connector gateway.
 * Never reads or requires a raw WORKOS_API_KEY inside the Sprite.
 */
export async function resolveWorkOsConfig(baseUrl: string): Promise<WorkOsConfig> {
  const redirectUri = `${baseUrl.replace(/\/+$/, "")}/auth/callback`;
  const clientId = process.env.WORKOS_CLIENT_ID?.trim();
  const discovery = await discoverConnector("workos");

  if (!discovery.available || !discovery.gatewayUrl || !clientId) {
    return {
      enabled: false,
      redirectUri,
      reason: !clientId
        ? "WORKOS_CLIENT_ID not set (optional; dashboard runs open locally)."
        : discovery.reason,
    };
  }

  return {
    enabled: true,
    clientId,
    redirectUri,
    gatewayUrl: discovery.gatewayUrl,
  };
}

export function buildWorkOsAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL("https://api.workos.com/user_management/authorize");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("provider", "authkit");
  url.searchParams.set("state", params.state);
  return url.toString();
}

export function generateStateToken(): string {
  return crypto.randomBytes(16).toString("hex");
}

export async function exchangeCodeViaGateway(params: {
  gatewayUrl: string;
  clientId: string;
  code: string;
}): Promise<{ ok: boolean; user?: WorkOsUser; error?: string }> {
  const resp = await postToGateway(params.gatewayUrl, "/user_management/authenticate", {
    grant_type: "authorization_code",
    client_id: params.clientId,
    code: params.code,
  });

  if (!resp.ok) {
    return { ok: false, error: `WorkOS gateway auth failed (HTTP ${resp.status}).` };
  }

  try {
    const parsed = JSON.parse(resp.text) as { user?: WorkOsUser };
    if (!parsed.user?.id || !parsed.user?.email) {
      return { ok: false, error: "WorkOS response missing user id/email." };
    }
    return {
      ok: true,
      user: {
        id: parsed.user.id,
        email: parsed.user.email,
        firstName: parsed.user.firstName,
        lastName: parsed.user.lastName,
      },
    };
  } catch {
    return { ok: false, error: "Invalid JSON from WorkOS gateway." };
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}
