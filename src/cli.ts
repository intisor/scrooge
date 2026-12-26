#!/usr/bin/env node
import { runScrooge } from "./runner/orchestrator";
import { startWebServer } from "./web/server";
import type { RunConfig, ScroogeVerdict } from "./types";

interface ParsedArgs {
  command?: string;
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const [command, ...rest] = argv;
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith("--")) continue;
    const equals = arg.indexOf("=");
    if (equals !== -1) {
      flags[arg.slice(2, equals)] = arg.slice(equals + 1);
    } else {
      const key = arg.slice(2);
      const next = rest[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    }
  }

  return { command, flags };
}

function parseMode(flag: string | boolean | undefined): "local" | "sprite" {
  return flag === "sprite" ? "sprite" : "local";
}

function flagString(flag: string | boolean | undefined): string | undefined {
  return typeof flag === "string" ? flag : undefined;
}

function line(width: number, ch = "-"): string {
  return ch.repeat(width);
}

function printVerdict(verdict: ScroogeVerdict): void {
  const width = 68;
  const out: string[] = [];

  out.push(line(width, "="));
  out.push("  SCROOGE v2026 - NAUGHTY/NICE HUMAN-FAULT AUDIT");
  out.push(line(width, "="));
  out.push(`  Run ID       : ${verdict.runId}`);
  out.push(`  Target       : ${verdict.targetUrl}`);
  out.push(`  Mode         : ${verdict.mode}`);
  out.push(`  Checkpoint   : ${verdict.baselineCheckpointId} (restores executed: ${verdict.restoresExecuted})`);
  out.push("  Secrets      : 0 in Sprite (gateway-only connectors)");
  if (verdict.repo || verdict.prNumber) {
    out.push(`  PR           : ${verdict.repo ?? "unknown"} #${verdict.prNumber ?? "?"}`);
  }
  out.push(line(width));
  out.push(`  SCORE   : ${verdict.score} / 100`);
  out.push(`  VERDICT : ** ${verdict.tier} **`);
  out.push(`  ${verdict.summaryLine}`);
  out.push(line(width));
  out.push("  PERSONAS");
  for (const persona of verdict.personas) {
    const tag = persona.passed ? "PASS" : "FAIL";
    const seconds = (persona.durationMs / 1000).toFixed(1).padStart(4, " ");
    out.push(
      `  [${tag}] ${persona.displayName.padEnd(32, " ")} ${seconds}s  findings: ${persona.findings.length}`
    );
  }
  out.push(line(width));
  out.push("  FINDINGS");
  if (verdict.findings.length === 0) {
    out.push("  None. Santa is suspicious but pleased.");
  }
  for (const finding of verdict.findings) {
    out.push(`  [${finding.severity}] ${finding.title} (-${finding.penaltyPoints}) <- ${finding.persona}`);
    out.push(`      evidence: ${finding.evidence}`);
    out.push(`      fix     : ${finding.recommendation}`);
  }
  out.push(line(width));
  if (verdict.repeatSins.length > 0) {
    out.push("  REPEAT SINS RECALLED");
    for (const sin of verdict.repeatSins) {
      out.push(`  * ${sin.findingCode}: seen ${sin.previousCount}x before, last on ${sin.lastSeenAt}`);
    }
    out.push(line(width));
  }
  out.push(
    `  CONNECTORS  github=${verdict.connectorsUsed.github}  pinecone=${verdict.connectorsUsed.pinecone}  box=${verdict.connectorsUsed.box ?? "skipped"}  deepgram=${verdict.connectorsUsed.deepgram ?? "skipped"}  gemini=${verdict.connectorsUsed.gemini ?? "skipped"}  discord=${verdict.connectorsUsed.discord}`
  );
  if (verdict.aiCritique) {
    out.push(`  AI CRITIQUE ${verdict.aiCritique}`);
  }
  out.push(line(width, "="));

  console.log(out.join("\n"));
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));

  const targetSpriteFlag = flagString(flags["target-sprite"]);

  if (command === "demo") {
    const mode = parseMode(flags.mode);
    const config: RunConfig = {
      targetUrl: "http://127.0.0.1:4173",
      mode,
      artifactsDir: "./artifacts",
      startDemoShop: true,
      targetSprite: targetSpriteFlag ?? process.env.SCROOGE_TARGET_SPRITE
    };
    const verdict = await runScrooge(config);
    printVerdict(verdict);
    console.log("[scrooge] artifacts written to artifacts/latest/verdict.json and artifacts/latest/report.html");
    console.log("[scrooge] dashboard: npm run serve then open http://127.0.0.1:8080");
    return;
  }

  if (command === "audit") {
    const url = flagString(flags.url);
    if (!url) {
      console.error("Usage: scrooge audit --url <targetUrl> [--repo owner/repo] [--pr 12] [--mode=local|sprite] [--target-sprite <sprite>]");
      process.exitCode = 1;
      return;
    }
    const prFlag = flagString(flags.pr);
    const config: RunConfig = {
      targetUrl: url,
      mode: parseMode(flags.mode),
      artifactsDir: "./artifacts",
      repo: flagString(flags.repo),
      prNumber: prFlag !== undefined && Number.isFinite(Number(prFlag)) ? Number(prFlag) : undefined,
      startDemoShop: false,
      targetSprite: targetSpriteFlag ?? process.env.SCROOGE_TARGET_SPRITE
    };
    const verdict = await runScrooge(config);
    printVerdict(verdict);
    return;
  }

  if (command === "serve") {
    const portFlag = flagString(flags.port);
    const port = portFlag !== undefined && Number.isFinite(Number(portFlag)) ? Number(portFlag) : 8080;
    const mode = parseMode(flags.mode);
    const handle = await startWebServer({
      port,
      mode,
      artifactsDir: "./artifacts",
      targetSprite: targetSpriteFlag ?? process.env.SCROOGE_TARGET_SPRITE
    });
    console.log(`[scrooge] Ugly Sweater dashboard on ${handle.url} (mode=${mode})`);
    const shutdown = async (): Promise<void> => {
      await handle.close();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    return;
  }

  console.log("Scrooge v2026 - Naughty/Nice Human-Fault Auditor");
  console.log("Usage:");
  console.log("  scrooge demo [--mode=local|sprite] [--target-sprite <name>]");
  console.log("  scrooge audit --url <targetUrl> [--repo owner/repo] [--pr <number>] [--mode=local|sprite] [--target-sprite <name>]");
  console.log("  scrooge serve [--port 8080] [--mode=local|sprite] [--target-sprite <name>]");
  process.exitCode = 1;
}

main().catch((error) => {
  console.error("[scrooge] fatal:", error);
  process.exit(1);
});
