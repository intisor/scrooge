import express from "express";
import fs from "node:fs";
import path from "node:path";
import type { Server } from "node:http";
import { fileURLToPath } from "node:url";
import { runScrooge } from "../runner/orchestrator";
import {
  buildWorkOsAuthorizeUrl,
  exchangeCodeViaGateway,
  generateStateToken,
  parseCookies,
  resolveWorkOsConfig,
  type WorkOsUser,
} from "../connectors/workos";
import type { ScroogeVerdict } from "../types";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface WebServerOptions {
  port?: number;
  mode?: "local" | "sprite";
  artifactsDir?: string;
  targetSprite?: string;
}

export interface WebServerHandle {
  server: Server;
  port: number;
  url: string;
  close: () => Promise<void>;
}

export async function startWebServer(options: WebServerOptions = {}): Promise<WebServerHandle> {
  const port = options.port ?? 8080;
  const mode = options.mode ?? "local";
  const artifactsDir = path.resolve(options.artifactsDir ?? "./artifacts");
  const latestVerdictPath = path.join(artifactsDir, "latest", "verdict.json");

  fs.mkdirSync(path.join(artifactsDir, "latest"), { recursive: true });

  const app = express();
  app.use(express.json());
  app.use("/artifacts", express.static(artifactsDir));
  app.use(express.static(path.join(__dirname, "public")));

  let demoRunning = false;
  const sessions = new Map<string, WorkOsUser>();
  const pendingStates = new Map<string, number>();

  function getSessionUser(cookieHeader: string | undefined): WorkOsUser | null {
    const sid = parseCookies(cookieHeader).scrooge_sid;
    return sid ? sessions.get(sid) ?? null : null;
  }

  function requestBaseUrl(req: express.Request): string {
    const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "http";
    const host = req.headers.host || `127.0.0.1:${port}`;
    return `${proto}://${host}`;
  }

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "scrooge-sweater-dashboard", mode });
  });

  app.get("/api/me", async (req, res) => {
    const cfg = await resolveWorkOsConfig(requestBaseUrl(req));
    const user = getSessionUser(req.headers.cookie);
    res.json({
      authenticated: Boolean(user),
      user,
      workosEnabled: cfg.enabled,
      reason: cfg.enabled ? undefined : cfg.reason,
    });
  });

  app.get("/auth/login", async (req, res) => {
    const cfg = await resolveWorkOsConfig(requestBaseUrl(req));
    if (!cfg.enabled || !cfg.clientId) {
      res.status(503).json({ error: cfg.reason ?? "WorkOS AuthKit connector not configured." });
      return;
    }
    const state = generateStateToken();
    pendingStates.set(state, Date.now());
    const authUrl = buildWorkOsAuthorizeUrl({
      clientId: cfg.clientId,
      redirectUri: cfg.redirectUri,
      state,
    });
    res.redirect(authUrl);
  });

  app.get("/auth/callback", async (req, res) => {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!code || !state || !pendingStates.has(state)) {
      res.status(400).json({ error: "Invalid or expired OAuth state." });
      return;
    }
    pendingStates.delete(state);

    const cfg = await resolveWorkOsConfig(requestBaseUrl(req));
    if (!cfg.enabled || !cfg.gatewayUrl || !cfg.clientId) {
      res.status(503).json({ error: "WorkOS connector unavailable during callback." });
      return;
    }

    const result = await exchangeCodeViaGateway({
      gatewayUrl: cfg.gatewayUrl,
      clientId: cfg.clientId,
      code,
    });
    if (!result.ok || !result.user) {
      res.status(401).json({ error: result.error ?? "Authentication failed." });
      return;
    }

    const sid = generateStateToken();
    sessions.set(sid, result.user);
    res.setHeader("Set-Cookie", `scrooge_sid=${encodeURIComponent(sid)}; HttpOnly; Path=/; SameSite=Lax`);
    res.redirect("/");
  });

  app.get("/auth/logout", (req, res) => {
    const sid = parseCookies(req.headers.cookie).scrooge_sid;
    if (sid) sessions.delete(sid);
    res.setHeader("Set-Cookie", "scrooge_sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0");
    res.redirect("/");
  });

  app.get("/api/latest", (_req, res) => {
    try {
      const raw = fs.readFileSync(latestVerdictPath, "utf8");
      const verdict = JSON.parse(raw) as ScroogeVerdict;
      res.json(verdict);
    } catch {
      res.json({ empty: true });
    }
  });

  app.post("/api/run-demo", async (_req, res) => {
    if (demoRunning) {
      res.status(409).json({ error: "A Scrooge demo run is already in progress." });
      return;
    }
    demoRunning = true;
    try {
      const verdict = await runScrooge({
        targetUrl: "http://127.0.0.1:4173",
        mode,
        artifactsDir,
        startDemoShop: true,
        targetSprite: options.targetSprite ?? process.env.SCROOGE_TARGET_SPRITE
      });
      res.json(verdict);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      demoRunning = false;
    }
  });

  app.get("/", (_req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
  });

  const server = await new Promise<Server>((resolve, reject) => {
    const s = app.listen(port, "0.0.0.0", () => resolve(s));
    s.on("error", reject);
  });

  return {
    server,
    port,
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  };
}
