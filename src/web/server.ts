import express from "express";
import fs from "node:fs";
import path from "node:path";
import type { Server } from "node:http";
import { fileURLToPath } from "node:url";
import { runScrooge } from "../runner/orchestrator";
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

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "scrooge-sweater-dashboard", mode });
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
