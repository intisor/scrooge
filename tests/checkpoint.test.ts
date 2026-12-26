import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createCheckpointManager, planSpriteIsolation } from "../src/sprite/checkpoint";

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "scrooge-checkpoint-test-"));
const stubSprite = path.join(tempRoot, "fake-sprite.mjs");
const logFile = path.join(tempRoot, "sprite-calls.jsonl");
const projectRoot = path.join(tempRoot, "project");
const demoDb = path.join(projectRoot, "demo-shop", "orders.db");

let server: http.Server;
let baseUrl = "";
let resetCount = 0;
let artifactsCounter = 0;
let originalEnv: NodeJS.ProcessEnv;

function nextArtifactsDir(): string {
  artifactsCounter += 1;
  return path.join(tempRoot, `artifacts-${artifactsCounter}`);
}

function readCalls(): string[][] {
  const raw = fs.readFileSync(logFile, "utf8").trim();
  if (!raw) return [];
  return raw.split("\n").map((line) => JSON.parse(line) as string[]);
}

beforeAll(async () => {
  originalEnv = { ...process.env };

  fs.mkdirSync(path.dirname(demoDb), { recursive: true });
  fs.writeFileSync(demoDb, "original-db", "utf8");

  // Stub sprite CLI: records every invocation and returns a fixed checkpoint id.
  fs.writeFileSync(
    stubSprite,
    `import fs from "node:fs";
const args = process.argv.slice(2);
fs.appendFileSync(process.env.SCROOGE_SPRITE_STUB_LOG, JSON.stringify(args) + "\\n");
if (args[0] === "checkpoint" && args[1] === "create") {
  console.log("Checkpoint created: v7");
  process.exit(0);
}
if (args[0] === "restore") {
  console.log("Restored");
  process.exit(0);
}
console.error("unexpected sprite args", args);
process.exit(2);
`,
    "utf8"
  );

  server = http.createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === "/api/reset" && req.method === "POST") {
      resetCount += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;

  process.env.SPRITE_BIN = stubSprite;
  process.env.SCROOGE_SPRITE_STUB_LOG = logFile;
});

beforeEach(() => {
  fs.writeFileSync(logFile, "", "utf8");
  fs.writeFileSync(demoDb, "original-db", "utf8");
  resetCount = 0;
  delete process.env.SCROOGE_SPRITE_NAME;
  delete process.env.SPRITE_NAME;
});

afterAll(async () => {
  process.env = originalEnv;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe("safe Sprite restore", () => {
  it("creates and restores the checkpoint on the separate target Sprite only", async () => {
    process.env.SCROOGE_SPRITE_NAME = "scrooge";
    const artifactsDir = nextArtifactsDir();

    const manager = createCheckpointManager({
      mode: "sprite",
      targetUrl: baseUrl,
      artifactsDir,
      projectRoot,
      targetSprite: "scrooge-target"
    });

    const id = await manager.createBaseline("scrooge-baseline");
    expect(id).toBe("v7");

    await manager.restore(id);
    const calls = readCalls();

    expect(calls[0]).toEqual([
      "checkpoint",
      "create",
      "-s",
      "scrooge-target",
      "--comment",
      "scrooge-baseline"
    ]);
    expect(calls[1]).toEqual(["restore", "-s", "scrooge-target", "v7"]);
    // No restore call may omit -s (that would restart the dashboard Sprite).
    expect(calls.some((call) => call[0] === "restore" && !call.includes("-s"))).toBe(false);
    expect(planSpriteIsolation({ mode: "sprite", targetSprite: "scrooge-target" })).toMatchObject({
      crossSprite: true,
      targetSprite: "scrooge-target"
    });
  });

  it("never runs sprite restore on the current Sprite when no target Sprite is set", async () => {
    const artifactsDir = nextArtifactsDir();
    const manager = createCheckpointManager({
      mode: "sprite",
      targetUrl: baseUrl,
      artifactsDir,
      projectRoot
    });

    const id = await manager.createBaseline("scrooge-baseline");
    expect(id).toBe("v7");
    expect(fs.readFileSync(path.join(artifactsDir, "baseline.db"), "utf8")).toBe("original-db");

    fs.writeFileSync(demoDb, "dirty-db", "utf8");
    const resetsBefore = resetCount;
    await manager.restore(id);

    const calls = readCalls();
    expect(calls[0]).toEqual(["checkpoint", "create", "--comment", "scrooge-baseline"]);
    expect(calls.filter((call) => call[0] === "restore")).toHaveLength(0);
    expect(fs.readFileSync(demoDb, "utf8")).toBe("original-db");
    expect(resetCount).toBeGreaterThan(resetsBefore);
    expect(planSpriteIsolation({ mode: "sprite" }).crossSprite).toBe(false);
  });

  it("blocks restore when targetSprite is the current Sprite and uses the app-level reset", async () => {
    process.env.SCROOGE_SPRITE_NAME = "scrooge";
    const artifactsDir = nextArtifactsDir();
    const manager = createCheckpointManager({
      mode: "sprite",
      targetUrl: baseUrl,
      artifactsDir,
      projectRoot,
      targetSprite: "scrooge"
    });

    const id = await manager.createBaseline("baseline");
    expect(id).toBe("v7");
    fs.writeFileSync(demoDb, "dirty-db", "utf8");

    const plan = planSpriteIsolation({ mode: "sprite", targetSprite: "scrooge" });
    expect(plan.crossSprite).toBe(false);
    expect(plan.reason).toContain("current Sprite");

    await manager.restore(id);
    const calls = readCalls();
    expect(calls.filter((call) => call[0] === "restore")).toHaveLength(0);
    expect(fs.readFileSync(demoDb, "utf8")).toBe("original-db");
  });

  it("keeps local mode on the snapshot fallback with no sprite CLI calls", async () => {
    const artifactsDir = nextArtifactsDir();
    const manager = createCheckpointManager({
      mode: "local",
      targetUrl: baseUrl,
      artifactsDir,
      projectRoot
    });

    const id = await manager.createBaseline("baseline");
    expect(id).toBe("local-baseline-v1");

    fs.writeFileSync(demoDb, "dirty-db", "utf8");
    await manager.restore(id);

    expect(readCalls()).toHaveLength(0);
    expect(fs.readFileSync(demoDb, "utf8")).toBe("original-db");
  });
});
