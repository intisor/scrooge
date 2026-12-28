import { describe, expect, it, vi, afterEach } from "vitest";
import {
  buildWorkOsAuthorizeUrl,
  exchangeCodeViaGateway,
  generateStateToken,
  parseCookies,
} from "../src/connectors/workos";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WorkOS zero-token AuthKit connector", () => {
  it("builds a valid AuthKit authorize URL with CSRF state", () => {
    const state = generateStateToken();
    const url = new URL(
      buildWorkOsAuthorizeUrl({
        clientId: "client_123",
        redirectUri: "https://scrooge.fly.dev/auth/callback",
        state,
      })
    );
    expect(url.origin).toBe("https://api.workos.com");
    expect(url.pathname).toBe("/user_management/authorize");
    expect(url.searchParams.get("client_id")).toBe("client_123");
    expect(url.searchParams.get("provider")).toBe("authkit");
    expect(url.searchParams.get("state")).toBe(state);
  });

  it("exchanges authorization code via Sprites gateway without Authorization header", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          user: { id: "user_01", email: "judge@fly.io", firstName: "Fly" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await exchangeCodeViaGateway({
      gatewayUrl: "https://gateway.sprites.local/workos",
      clientId: "client_123",
      code: "code_abc",
    });

    expect(res.ok).toBe(true);
    expect(res.user?.email).toBe("judge@fly.io");
    const init = fetchSpy.mock.calls[0]?.[1];
    expect((init?.headers as Record<string, string>)?.Authorization).toBeUndefined();
  });

  it("parses session cookie safely", () => {
    const cookies = parseCookies("a=1; scrooge_sid=deadbeef%3D; theme=dark");
    expect(cookies.scrooge_sid).toBe("deadbeef=");
    expect(cookies.theme).toBe("dark");
  });
});
