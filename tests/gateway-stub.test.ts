import fs from "node:fs";
import http from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RUBRIC } from "../src/analysis/scorer";
import { discoverConnector } from "../src/connectors/gateway";
import { postGitHubAudit } from "../src/connectors/github";
import { syncPinecone } from "../src/connectors/pinecone";
import { postDiscordAudit } from "../src/connectors/discord";
import { runScrooge } from "../src/runner/orchestrator";
import type {
  FindingCode,
  FrictionFinding,
  PersonaId,
  ScroogeVerdict
} from "../src/types";

interface RecordedRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: any;
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "scrooge-gateway-test-"));
const stubSpriteEnv = path.join(tempRoot, "fake-sprite-env.mjs");
const requests: RecordedRequest[] = [];
const stubState = { failUpsert: false };

let server: http.Server;
let baseUrl = "";
let originalEnv: NodeJS.ProcessEnv;
let dirCounter = 0;

function freshDir(name: string): string {
  dirCounter += 1;
  const dir = path.join(tempRoot, `${name}-${dirCounter}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function finding(code: FindingCode, persona: PersonaId = "gremlin"): FrictionFinding {
  const rubric = RUBRIC[code];
  return {
    code,
    persona,
    severity: rubric.severity,
    title: rubric.label,
    evidence: `observed ${code} during the run`,
    recommendation: `fix ${code}`,
    penaltyPoints: rubric.penaltyPoints
  };
}

function makeVerdict(overrides: Partial<ScroogeVerdict> = {}): ScroogeVerdict {
  const findings = overrides.findings ?? [finding("RAW_SERVER_ERROR_LEAKED")];
  return {
    runId: "run-stub-1",
    timestamp: "2026-12-26T05:00:00.000Z",
    targetUrl: "http://127.0.0.1:4173",
    repo: "acme/shop",
    prNumber: 12,
    mode: "local",
    baselineCheckpointId: "local-baseline-v1",
    restoresExecuted: 3,
    score: 0,
    tier: "KRAMPUS",
    summaryLine: "Hostile cold logic detected. Users are already back on paper notebooks.",
    personas: [],
    findings,
    repeatSins: [],
    connectorsUsed: { github: "skipped", pinecone: "skipped", discord: "skipped" },
    ...overrides
  };
}

function gatewayRequests(provider: string): RecordedRequest[] {
  return requests.filter((request) => request.url.startsWith(`/v1/gateway/${provider}/conn_test/`));
}

function expectNoAuthHeaders(): void {
  for (const request of requests) {
    expect(request.headers.authorization).toBeUndefined();
    expect(request.headers["x-api-key"]).toBeUndefined();
    expect(request.headers["x-pinecone-api-key"]).toBeUndefined();
  }
}

beforeAll(async () => {
  originalEnv = { ...process.env };

  fs.writeFileSync(
    stubSpriteEnv,
    `const args = process.argv.slice(2);
const base = process.env.SCROOGE_GATEWAY_STUB_URL || "";
const missing = (process.env.SCROOGE_FAKE_MISSING_PROVIDERS || "").split(",").filter(Boolean);
if (args[0] === "connectors" && args[1] === "find") {
  const provider = args[2];
  if (!base || missing.includes(provider)) {
    console.error("Connector " + provider + " not attached. Attach it at https://fly.io/app/sprites/connectors");
    process.exit(1);
  }
  console.log("Gateway URL: " + base + "/v1/gateway/" + provider + "/conn_test");
  process.exit(0);
}
console.error("unsupported args", args);
process.exit(2);
`,
    "utf8"
  );

  server = http.createServer(async (req, res) => {
    const url = req.url ?? "";
    let raw = "";
    for await (const chunk of req) raw += chunk;

    let body: any = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = null;
    }

    requests.push({ method: req.method ?? "", url, headers: req.headers, body });

    if (url.includes("/comments")) {
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: 1001 }));
      return;
    }

    if (url.endsWith("/query")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          matches: [
            { id: "old-1", metadata: { findingCode: "RAW_SERVER_ERROR_LEAKED", timestamp: "2026-12-20T00:00:00.000Z" } },
            { id: "old-2", metadata: { findingCode: "RAW_SERVER_ERROR_LEAKED", timestamp: "2026-12-24T00:00:00.000Z" } }
          ]
        })
      );
      return;
    }

    if (url.endsWith("/vectors/upsert")) {
      if (stubState.failUpsert) {
        res.writeHead(500, { "content-type": "text/plain" });
        res.end("gateway upstream failure");
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ upsertedCount: body?.vectors?.length ?? 0 }));
      return;
    }

    if (url.includes("/channels/") && url.endsWith("/messages")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "msg_1" }));
      return;
    }

    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;

  process.env.SPRITE_ENV_BIN = stubSpriteEnv;
  process.env.SCROOGE_GATEWAY_STUB_URL = baseUrl;
  delete process.env.DISCORD_CHANNEL_ID;
});

beforeEach(() => {
  requests.length = 0;
  stubState.failUpsert = false;
  delete process.env.SCROOGE_FAKE_MISSING_PROVIDERS;
});

afterAll(async () => {
  process.env = originalEnv;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe("connector gateway with a local stub", () => {
  it("discovers a gateway URL through the stub sprite-env", async () => {
    const discovery = await discoverConnector("github");
    expect(discovery.available).toBe(true);
    expect(discovery.gatewayUrl).toBe(`${baseUrl}/v1/gateway/github/conn_test`);
  });

  it("reports available false with a setup link when a connector is missing", async () => {
    process.env.SCROOGE_FAKE_MISSING_PROVIDERS = "discord";
    const discovery = await discoverConnector("discord");
    expect(discovery.available).toBe(false);
    expect(discovery.setupLink).toBe("https://fly.io/app/sprites/connectors");
  });

  it("posts the GitHub audit through the gateway with no Authorization header", async () => {
    const artifactsDir = freshDir("github");
    const runDir = freshDir("github-run");
    const markdown = "# Scrooge Audit\n\nVerdict: KRAMPUS (0/100)";
    const verdict = makeVerdict();

    const result = await postGitHubAudit({ verdict, markdown, runDir, artifactsDir });
    expect(result.status).toBe("sent");

    const posts = gatewayRequests("github");
    expect(posts).toHaveLength(1);
    expect(posts[0].method).toBe("POST");
    expect(posts[0].url).toBe("/v1/gateway/github/conn_test/repos/acme/shop/issues/12/comments");
    expect(posts[0].headers["content-type"]).toContain("application/json");
    expect(posts[0].body).toEqual({ body: `<!-- scrooge-audit -->\n${markdown}` });
    expectNoAuthHeaders();
    expect(fs.existsSync(path.join(runDir, "github-payload.json"))).toBe(false);
  });

  it("skips GitHub when repo or PR number is missing", async () => {
    const artifactsDir = freshDir("github-skip");
    const runDir = freshDir("github-skip-run");
    const result = await postGitHubAudit({
      verdict: makeVerdict({ repo: undefined }),
      markdown: "# Audit",
      runDir,
      artifactsDir
    });
    expect(result.status).toBe("skipped");
    expect(requests).toHaveLength(0);
  });

  it("recalls repeat sins and upserts 16-dim vectors through the Pinecone gateway", async () => {
    const artifactsDir = freshDir("pinecone");
    const runDir = freshDir("pinecone-run");
    const findings = [
      finding("RAW_SERVER_ERROR_LEAKED", "gremlin"),
      finding("DUPLICATE_WRITE_ON_RETRY", "doubleclicker")
    ];

    const result = await syncPinecone({
      runId: "run-pinecone-1",
      repo: "acme/shop",
      timestamp: "2026-12-26T05:10:00.000Z",
      findings,
      runDir,
      artifactsDir
    });

    expect(result.status).toBe("sent");
    expect(result.repeatSins).toEqual([
      {
        findingCode: "RAW_SERVER_ERROR_LEAKED",
        previousCount: 2,
        lastSeenAt: "2026-12-24T00:00:00.000Z"
      }
    ]);

    const pineconeCalls = gatewayRequests("pinecone");
    const queries = pineconeCalls.filter((call) => call.url.endsWith("/query"));
    const upserts = pineconeCalls.filter((call) => call.url.endsWith("/vectors/upsert"));

    expect(queries).toHaveLength(2);
    for (const query of queries) {
      expect(query.url).toBe("/v1/gateway/pinecone/conn_test/indexes/scrooge-sins/query");
      expect(query.body.vector).toHaveLength(16);
      expect(query.body.topK).toBe(50);
      expect(query.body.includeMetadata).toBe(true);
      expect(query.body.filter).toEqual({ repo: { $eq: "acme/shop" } });
    }

    expect(upserts).toHaveLength(1);
    expect(upserts[0].body.vectors).toHaveLength(2);
    for (const vector of upserts[0].body.vectors) {
      expect(vector.values).toHaveLength(16);
      expect(vector.id.startsWith("run-pinecone-1-")).toBe(true);
      expect(vector.metadata).toEqual({
        repo: "acme/shop",
        findingCode: expect.any(String),
        persona: expect.any(String),
        timestamp: "2026-12-26T05:10:00.000Z"
      });
    }
    expectNoAuthHeaders();
  });

  it("falls back to a mocked payload when the Pinecone upsert fails", async () => {
    stubState.failUpsert = true;
    const artifactsDir = freshDir("pinecone-fail");
    const runDir = freshDir("pinecone-fail-run");

    const result = await syncPinecone({
      runId: "run-pinecone-fail",
      repo: "acme/shop",
      timestamp: "2026-12-26T05:20:00.000Z",
      findings: [finding("RAW_SERVER_ERROR_LEAKED")],
      runDir,
      artifactsDir
    });

    expect(result.status).toBe("mocked");
    // Query succeeded before the upsert failed, so repeat sins are still recalled.
    expect(result.repeatSins).toHaveLength(1);
    expect(result.repeatSins[0].previousCount).toBe(2);

    const payloadPath = path.join(runDir, "pinecone-payload.json");
    expect(fs.existsSync(payloadPath)).toBe(true);
    const payload = JSON.parse(fs.readFileSync(payloadPath, "utf8"));
    expect(payload.operation).toBe("vectors/upsert");
    expect(payload.vectors).toHaveLength(1);
    expect(payload.vectors[0].values).toHaveLength(16);
    expect(fs.existsSync(path.join(artifactsDir, "latest", "pinecone.json"))).toBe(true);
  });

  it("posts the Discord embed with score, tier, and top 3 findings", async () => {
    const artifactsDir = freshDir("discord");
    const runDir = freshDir("discord-run");
    const findings = [
      finding("DUPLICATE_WRITE_ON_RETRY", "doubleclicker"),
      finding("RAW_SERVER_ERROR_LEAKED", "gremlin"),
      finding("DRAFT_WIPED_ON_RELOAD", "abandoner"),
      finding("RED_BORDER_OF_SHAME", "gremlin")
    ];
    const verdict = makeVerdict({ findings });

    const result = await postDiscordAudit({ verdict, runDir, artifactsDir });
    expect(result.status).toBe("sent");

    const posts = gatewayRequests("discord");
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe("/v1/gateway/discord/conn_test/channels/scrooge-audits/messages");

    const embed = posts[0].body.embeds[0];
    expect(embed.title).toBe("Scrooge Audit: KRAMPUS (0/100)");
    expect(embed.description).toBe(verdict.summaryLine);
    // Target + top 3 findings + Run = 5 fields
    expect(embed.fields).toHaveLength(5);
    expect(embed.fields[1].name).toContain("Duplicate write on retry");
    expect(embed.fields[2].name).toContain("Raw server error leaked");
    expect(embed.fields[3].name).toContain("Draft wiped on reload");
    expect(embed.fields.some((field: { name: string }) => field.name.includes("Red border of shame"))).toBe(false);
    expectNoAuthHeaders();
  });

  it("saves a mocked Discord payload when the connector is missing", async () => {
    process.env.SCROOGE_FAKE_MISSING_PROVIDERS = "discord";
    const artifactsDir = freshDir("discord-missing");
    const runDir = freshDir("discord-missing-run");

    const result = await postDiscordAudit({
      verdict: makeVerdict(),
      runDir,
      artifactsDir
    });

    expect(result.status).toBe("mocked");
    expect(requests).toHaveLength(0);
    expect(fs.existsSync(path.join(runDir, "discord-payload.json"))).toBe(true);
    const latest = path.join(artifactsDir, "latest", "discord.json");
    expect(fs.existsSync(latest)).toBe(true);
    const saved = JSON.parse(fs.readFileSync(latest, "utf8"));
    expect(saved.embeds[0].title).toContain("Scrooge Audit");
  });

  it(
    "sends GitHub, Pinecone, and Discord through the gateway in a full orchestrator run",
    async () => {
      const artifactsDir = freshDir("orchestrator");
      const verdict = await runScrooge({
        targetUrl: "http://127.0.0.1:4173",
        mode: "local",
        startDemoShop: true,
        artifactsDir,
        repo: "acme/shop",
        prNumber: 12
      });

      expect(verdict.connectorsUsed).toMatchObject({
        github: "sent",
        pinecone: "sent",
        discord: "sent"
      });
      expect(verdict.tier).toBe("KRAMPUS");
      expect(verdict.repeatSins).toEqual([
        {
          findingCode: "RAW_SERVER_ERROR_LEAKED",
          previousCount: 2,
          lastSeenAt: "2026-12-24T00:00:00.000Z"
        }
      ]);

      const comments = gatewayRequests("github").filter((request) =>
        request.url.endsWith("/repos/acme/shop/issues/12/comments")
      );
      expect(comments).toHaveLength(1);
      expect(comments[0].body.body).toContain("KRAMPUS");
      expect(comments[0].body.body).toContain("DUPLICATE_WRITE_ON_RETRY");

      const queries = gatewayRequests("pinecone").filter((request) => request.url.endsWith("/query"));
      const upserts = gatewayRequests("pinecone").filter((request) => request.url.endsWith("/vectors/upsert"));
      expect(queries).toHaveLength(6);
      expect(upserts).toHaveLength(1);
      expect(upserts[0].body.vectors).toHaveLength(6);

      expect(gatewayRequests("discord")).toHaveLength(1);

      // Sent through the gateway, so no local fallback payload files are written.
      expect(fs.existsSync(path.join(artifactsDir, "latest", "github.json"))).toBe(false);
      expect(fs.existsSync(path.join(artifactsDir, "latest", "discord.json"))).toBe(false);
      expectNoAuthHeaders();
    },
    180_000
  );
});
