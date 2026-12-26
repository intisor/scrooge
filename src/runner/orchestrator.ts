import fs from "node:fs";
import path from "node:path";
import { startDemoShop, type DemoShopHandle } from "../../demo-shop/server";
import { scoreFindings } from "../analysis/scorer";
import { PERSONAS } from "../personas";
import { createCheckpointManager } from "../sprite/checkpoint";
import { postGitHubAudit } from "../connectors/github";
import { syncPinecone } from "../connectors/pinecone";
import { postDiscordAudit } from "../connectors/discord";
import { synthesizeVerdictRoast } from "../connectors/deepgram";
import { archiveToBox } from "../connectors/box";
import { generateAiCritique } from "../connectors/llm";
import { renderMarkdown, renderReportHtml } from "../web/renderReport";
import type { PersonaReport, RunConfig, ScroogeVerdict } from "../types";

function makeRunId(): string {
  const stamp = new Date()
    .toISOString()
    .replace(/\.\d+Z$/, "")
    .replace(/[-:]/g, "")
    .replace("T", "-");
  const suffix = Math.random().toString(36).slice(2, 6);
  return `run-${stamp}-${suffix}`;
}

async function waitForTarget(targetUrl: string, attempts = 60): Promise<void> {
  const healthUrl = `${targetUrl.replace(/\/+$/, "")}/health`;
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(healthUrl, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {
      // target may still be booting
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

/**
 * Boots the target -> baseline checkpoint -> 3 personas with restore after
 * each persona -> scorer -> zero-token connectors -> verdict artifacts.
 */
export async function runScrooge(config: RunConfig): Promise<ScroogeVerdict> {
  const mode = config.mode ?? "local";
  const targetUrl = config.targetUrl || "http://127.0.0.1:4173";
  const artifactsRoot = path.resolve(config.artifactsDir || "./artifacts");
  const runId = makeRunId();
  const runDir = path.join(artifactsRoot, runId);
  const latestDir = path.join(artifactsRoot, "latest");

  fs.mkdirSync(runDir, { recursive: true });
  fs.mkdirSync(latestDir, { recursive: true });

  let demoShop: DemoShopHandle | undefined;

  try {
    if (config.startDemoShop) {
      const port = Number(new URL(targetUrl).port || 4173);
      demoShop = await startDemoShop(port);
    }
    await waitForTarget(targetUrl);

    const checkpoint = createCheckpointManager({
      mode,
      targetUrl,
      artifactsDir: artifactsRoot,
      projectRoot: process.cwd(),
      targetSprite: config.targetSprite ?? process.env.SCROOGE_TARGET_SPRITE
    });

    const baselineCheckpointId = await checkpoint.createBaseline("scrooge-baseline");
    const timestamp = new Date().toISOString();

    const reports: PersonaReport[] = [];
    let restoresExecuted = 0;

    for (const entry of PERSONAS) {
      const absoluteScreenshot = path.join(runDir, `${entry.id}.png`);
      const relativeScreenshot = `${runId}/${entry.id}.png`;

      let report: PersonaReport;
      try {
        report = await entry.run({ targetUrl, screenshotPath: absoluteScreenshot });
      } catch (error) {
        console.error(`[orchestrator] persona ${entry.id} failed:`, error);
        report = {
          persona: entry.id,
          displayName: entry.displayName,
          durationMs: 0,
          passed: false,
          findings: []
        };
      }

      report.screenshotPath = relativeScreenshot;
      for (const finding of report.findings) {
        finding.screenshotPath = relativeScreenshot;
      }
      reports.push(report);

      try {
        await checkpoint.restore(baselineCheckpointId);
        restoresExecuted += 1;
      } catch (error) {
        console.error(`[orchestrator] restore after ${entry.id} failed:`, error);
      }
    }

    const allFindings = reports.flatMap((report) => report.findings);
    const scored = scoreFindings(allFindings);
    const findings = scored.uniqueFindings;

    const pinecone = await syncPinecone({
      runId,
      repo: config.repo,
      timestamp,
      findings,
      runDir,
      artifactsDir: artifactsRoot
    });

    const verdict: ScroogeVerdict = {
      runId,
      timestamp,
      targetUrl,
      repo: config.repo,
      prNumber: config.prNumber,
      mode,
      baselineCheckpointId,
      restoresExecuted,
      score: scored.score,
      tier: scored.tier,
      summaryLine: scored.summaryLine,
      personas: reports,
      findings,
      repeatSins: pinecone.repeatSins,
      connectorsUsed: {
        github: "skipped",
        pinecone: pinecone.status,
        discord: "skipped",
        box: "skipped",
        deepgram: "skipped",
        gemini: "skipped"
      }
    };

    const ai = await generateAiCritique(verdict);
    verdict.connectorsUsed.gemini = ai.status;
    if (ai.critique) verdict.aiCritique = ai.critique;

    const markdown = renderMarkdown(verdict);
    const [deepgram, github, discord] = await Promise.all([
      synthesizeVerdictRoast({
        verdict,
        runDir,
        artifactsDir: artifactsRoot,
        scriptOverride: ai.roastScript
      }),
      postGitHubAudit({ verdict, markdown, runDir, artifactsDir: artifactsRoot }),
      postDiscordAudit({ verdict, runDir, artifactsDir: artifactsRoot })
    ]);

    verdict.connectorsUsed.deepgram = deepgram.status;
    if (deepgram.audioPath) verdict.voiceRoastPath = deepgram.audioPath;
    verdict.connectorsUsed.github = github.status;
    verdict.connectorsUsed.discord = discord.status;

    const finalMarkdown = renderMarkdown(verdict);
    const html = renderReportHtml(verdict);
    const verdictJson = JSON.stringify(verdict, null, 2);

    fs.writeFileSync(path.join(runDir, "verdict.json"), verdictJson, "utf8");
    fs.writeFileSync(path.join(runDir, "report.md"), finalMarkdown, "utf8");
    fs.writeFileSync(path.join(runDir, "report.html"), html, "utf8");

    const box = await archiveToBox({
      verdict,
      runDir,
      artifactsDir: artifactsRoot
    });
    verdict.connectorsUsed.box = box.status;
    if (box.folderId) verdict.boxFolderId = box.folderId;

    const finalVerdictJson = JSON.stringify(verdict, null, 2);
    const finalHtml = renderReportHtml(verdict);
    fs.writeFileSync(path.join(runDir, "verdict.json"), finalVerdictJson, "utf8");
    fs.writeFileSync(path.join(runDir, "report.html"), finalHtml, "utf8");
    fs.writeFileSync(path.join(latestDir, "verdict.json"), finalVerdictJson, "utf8");
    fs.writeFileSync(path.join(latestDir, "report.md"), finalMarkdown, "utf8");
    fs.writeFileSync(path.join(latestDir, "report.html"), finalHtml, "utf8");

    return verdict;
  } finally {
    if (demoShop) {
      await demoShop.close().catch(() => undefined);
    }
  }
}
