import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { startHumaneShop } from "../demo-shop-humane/server";
import { runScrooge } from "../src/runner/orchestrator";

interface SuiteResult {
  target: "ColdLogic Shop" | "HumaneLogic Shop";
  runs: number;
  scores: number[];
  tiers: string[];
  findingsPerRun: number[];
  totalMs: number[];
  personaMs: Record<string, number[]>;
  connectorStatus: Record<string, string>;
}

function stats(values: number[]): { min: number; median: number; max: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return {
    min: Math.round(sorted[0] ?? 0),
    median: Math.round(median),
    max: Math.round(sorted[sorted.length - 1] ?? 0)
  };
}

async function runSuite(
  target: "ColdLogic Shop" | "HumaneLogic Shop",
  runs: number,
  artifactsDir: string
): Promise<SuiteResult> {
  const result: SuiteResult = {
    target,
    runs,
    scores: [],
    tiers: [],
    findingsPerRun: [],
    totalMs: [],
    personaMs: { gremlin: [], doubleclicker: [], abandoner: [] },
    connectorStatus: {}
  };

  const humane = target === "HumaneLogic Shop" ? await startHumaneShop(4174) : undefined;
  try {
    for (let i = 0; i < runs; i++) {
      const start = Date.now();
      const verdict = await runScrooge({
        targetUrl: humane ? humane.url : "http://127.0.0.1:4173",
        mode: "local",
        artifactsDir,
        startDemoShop: target === "ColdLogic Shop",
        repo: `bench/${target === "ColdLogic Shop" ? "cold" : "humane"}`
      });
      const elapsed = Date.now() - start;

      result.scores.push(verdict.score);
      result.tiers.push(verdict.tier);
      result.findingsPerRun.push(verdict.findings.length);
      result.totalMs.push(elapsed);
      for (const p of verdict.personas) {
        result.personaMs[p.persona] = result.personaMs[p.persona] ?? [];
        result.personaMs[p.persona].push(p.durationMs);
      }
      result.connectorStatus = {
        github: verdict.connectorsUsed.github,
        pinecone: verdict.connectorsUsed.pinecone,
        box: verdict.connectorsUsed.box ?? "skipped",
        deepgram: verdict.connectorsUsed.deepgram ?? "skipped",
        discord: verdict.connectorsUsed.discord
      };
      console.log(
        `[bench] ${target} run ${i + 1}/${runs}: ${verdict.score}/100 ${verdict.tier} (${verdict.findings.length} findings, ${elapsed}ms)`
      );
    }
  } finally {
    if (humane) await humane.close().catch(() => undefined);
  }

  return result;
}

async function main(): Promise<void> {
  const runs = Number(process.env.BENCH_RUNS ?? 3);
  const benchRoot = fs.mkdtempSync(path.join(os.tmpdir(), "scrooge-bench-"));
  const startedAt = new Date().toISOString();

  const cold = await runSuite("ColdLogic Shop", runs, path.join(benchRoot, "cold"));
  const humane = await runSuite("HumaneLogic Shop", runs, path.join(benchRoot, "humane"));

  const coldTotal = stats(cold.totalMs);
  const humaneTotal = stats(humane.totalMs);
  const coldDetectedAll = cold.findingsPerRun.every((n) => n === 6);
  const humaneFalsePositives = humane.findingsPerRun.reduce((a, b) => a + b, 0);

  const md = [
    "# Scrooge Human-Fault Tolerance Benchmarks",
    "",
    `Measured on \`${os.platform()} ${os.arch()}\` (Node \`${process.version}\`) at \`${startedAt}\` with **N=${runs}** full Playwright runs per target.`,
    "",
    "## Summary: True Positives vs. False Positives",
    "",
    "| Target App | Expected Tier | Observed Scores | Observed Findings | Total Run (min / median / max ms) |",
    "| --- | --- | --- | --- | --- |",
    `| **ColdLogic Shop** (6 deliberate traps) | \`KRAMPUS\` (0/100) | \`${cold.scores.join(", ")}\` | \`${cold.findingsPerRun.join(", ")}\` / 6 | \`${coldTotal.min} / ${coldTotal.median} / ${coldTotal.max}\` |`,
    `| **HumaneLogic Shop** (0 traps control) | \`NICE\` (100/100) | \`${humane.scores.join(", ")}\` | \`${humane.findingsPerRun.join(", ")}\` / 0 | \`${humaneTotal.min} / ${humaneTotal.median} / ${humaneTotal.max}\` |`,
    "",
    `- **Detection rate (ColdLogic):** ${coldDetectedAll ? "100% (6/6 traps on every run)" : "partial"}`,
    `- **False positives (HumaneLogic):** ${humaneFalsePositives} across ${runs} runs`,
    "",
    "## Per-Persona Latency (median ms)",
    "",
    "| Persona | ColdLogic Shop (ms) | HumaneLogic Shop (ms) |",
    "| --- | --- | --- |",
    `| \`gremlin\` | ${stats(cold.personaMs.gremlin).median} | ${stats(humane.personaMs.gremlin).median} |`,
    `| \`doubleclicker\` | ${stats(cold.personaMs.doubleclicker).median} | ${stats(humane.personaMs.doubleclicker).median} |`,
    `| \`abandoner\` | ${stats(cold.personaMs.abandoner).median} | ${stats(humane.personaMs.abandoner).median} |`,
    "",
    "## Zero-Token Connector Status (Last Run)",
    "",
    "```json",
    JSON.stringify(cold.connectorStatus, null, 2),
    "```",
    "",
    "Reproduce locally or inside a Fly.io Sprite with:",
    "",
    "```bash",
    `BENCH_RUNS=${runs} npm run bench`,
    "```",
    ""
  ].join("\n");

  const outDir = path.resolve("artifacts/benchmarks");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "latest.json"), JSON.stringify({ startedAt, runs, cold, humane }, null, 2), "utf8");
  fs.writeFileSync(path.resolve("docs/BENCHMARKS.md"), md, "utf8");
  console.log(`[bench] wrote docs/BENCHMARKS.md and artifacts/benchmarks/latest.json`);
}

main().catch((err) => {
  console.error("[bench] fatal:", err);
  process.exit(1);
});
