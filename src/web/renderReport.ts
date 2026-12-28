import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { FrictionFinding, ScroogeVerdict } from "../types";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function escapeHtml(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function connectorLabel(status: string): string {
  if (status === "sent") return "SENT via gateway";
  if (status === "mocked") return "MOCKED (payload saved locally)";
  return "SKIPPED";
}

export function renderMarkdown(verdict: ScroogeVerdict): string {
  const lines: string[] = [];
  const tierEmoji = verdict.tier === "NICE" ? "🎁" : verdict.tier === "COAL" ? "🪨" : "👹";

  lines.push(`# ${tierEmoji} Scrooge Naughty / Nice Audit: ${verdict.tier} (${verdict.score}/100)`);
  lines.push("");
  lines.push(`> ${verdict.summaryLine}`);
  lines.push("");
  lines.push(`- **Target:** ${verdict.targetUrl}`);
  lines.push(`- **Run:** \`${verdict.runId}\``);
  lines.push(`- **Timestamp:** ${verdict.timestamp}`);
  lines.push(`- **Mode:** ${verdict.mode}`);
  lines.push(`- **Baseline checkpoint:** \`${verdict.baselineCheckpointId}\` (restores executed: ${verdict.restoresExecuted})`);
  lines.push("- **Secrets held in Sprite:** 0 (gateway-only connectors)");
  if (verdict.repo || verdict.prNumber) {
    lines.push(`- **PR:** ${verdict.repo ?? "unknown"} #${verdict.prNumber ?? "?"}`);
  }
  lines.push("");

  lines.push("## Persona Results");
  lines.push("");
  lines.push("| Persona | Duration | Result | Findings |");
  lines.push("| --- | --- | --- | --- |");
  for (const persona of verdict.personas) {
    const seconds = (persona.durationMs / 1000).toFixed(1);
    const result = persona.passed ? "PASSED" : "CAUGHT";
    const codes = persona.findings.map((finding) => `\`${finding.code}\``).join(", ") || "none";
    lines.push(`| ${persona.displayName} | ${seconds}s | ${result} | ${codes} |`);
  }
  lines.push("");

  lines.push("## Findings");
  lines.push("");
  if (verdict.findings.length === 0) {
    lines.push("No human-fault findings detected. Santa is suspicious but pleased.");
    lines.push("");
  }
  for (const finding of verdict.findings) {
    lines.push(`### [${finding.severity.toUpperCase()}] ${finding.title} (-${finding.penaltyPoints})`);
    lines.push("");
    lines.push(`- **Code:** \`${finding.code}\``);
    lines.push(`- **Persona:** \`${finding.persona}\``);
    lines.push(`- **Evidence:** ${finding.evidence}`);
    lines.push(`- **PLSE fix:** ${finding.recommendation}`);
    lines.push("");
  }

  if (verdict.repeatSins.length > 0) {
    lines.push("## Repeat Sins Recalled From Pinecone");
    lines.push("");
    lines.push("| Finding Code | Previous Count | Last Seen |");
    lines.push("| --- | --- | --- |");
    for (const sin of verdict.repeatSins) {
      lines.push(`| \`${sin.findingCode}\` | ${sin.previousCount} | ${sin.lastSeenAt} |`);
    }
    lines.push("");
  }

  lines.push("## Connector Delivery");
  lines.push("");
  lines.push("| Connector | Status |");
  lines.push("| --- | --- |");
  lines.push(`| GitHub | ${connectorLabel(verdict.connectorsUsed.github)} |`);
  lines.push(`| Pinecone | ${connectorLabel(verdict.connectorsUsed.pinecone)} |`);
  lines.push(`| Box | ${connectorLabel(verdict.connectorsUsed.box ?? "skipped")} |`);
  lines.push(`| Deepgram | ${connectorLabel(verdict.connectorsUsed.deepgram ?? "skipped")} |`);
  lines.push(`| Gemini | ${connectorLabel(verdict.connectorsUsed.gemini ?? "skipped")} |`);
  lines.push(`| Discord | ${connectorLabel(verdict.connectorsUsed.discord)} |`);
  if (verdict.aiCritique) {
    lines.push("");
    lines.push("## AI Critique (Zero-Token Gemini Connector)");
    lines.push("");
    lines.push(verdict.aiCritique);
  }
  lines.push("");
  lines.push("_Posted by Scrooge via Fly.io Sprites zero-token connectors. No API key lives inside the Sprite._");

  return lines.join("\n");
}

function findingsHtml(findings: FrictionFinding[]): string {
  if (findings.length === 0) {
    return `<p class="no-findings">No human-fault findings. Suspiciously humane.</p>`;
  }
  return `<ul class="finding-list">${findings
    .map(
      (finding) => `<li class="finding finding-${escapeHtml(finding.severity)}">
        <div class="finding-head">
          <span class="severity-pill severity-${escapeHtml(finding.severity)}">${escapeHtml(finding.severity)}</span>
          <strong>${escapeHtml(finding.title)}</strong>
          <span class="penalty">-${finding.penaltyPoints}</span>
        </div>
        <p class="evidence"><span class="label">Evidence:</span> ${escapeHtml(finding.evidence || "not captured")}</p>
        <p class="fix"><span class="label">PLSE fix:</span> ${escapeHtml(finding.recommendation || "none")}</p>
      </li>`
    )
    .join("")}</ul>`;
}

export function renderScorecardHtml(verdict: ScroogeVerdict, imagePrefix: string): string {
  const personaCards = verdict.personas
    .map((persona) => {
      const seconds = (persona.durationMs / 1000).toFixed(1);
      const status = persona.passed ? "PASSED" : `CAUGHT ${persona.findings.length}`;
      const img = persona.screenshotPath
        ? `<img class="persona-shot" src="${escapeHtml(imagePrefix + persona.screenshotPath)}" alt="${escapeHtml(persona.displayName)} evidence screenshot" />`
        : "";
      return `<article class="persona-card persona-${escapeHtml(persona.persona)}">
        <div class="persona-top">
          <h3>${escapeHtml(persona.displayName)}</h3>
          <span class="persona-status ${persona.passed ? "status-pass" : "status-fail"}">${escapeHtml(status)}</span>
        </div>
        <p class="persona-meta">persona: ${escapeHtml(persona.persona)} | duration: ${seconds}s</p>
        ${findingsHtml(persona.findings)}
        ${img}
      </article>`;
    })
    .join("");

  const repeatSins =
    verdict.repeatSins.length === 0
      ? `<p class="no-findings">No repeat sins recalled yet. Cause chaos again and Scrooge will remember.</p>`
      : `<ul class="repeat-list">${verdict.repeatSins
          .map(
            (sin) => `<li>
              <code>${escapeHtml(sin.findingCode)}</code>
              <span>seen ${sin.previousCount}x before, last on ${escapeHtml(sin.lastSeenAt)}</span>
            </li>`
          )
          .join("")}</ul>`;

  return `<div class="security-banner" id="securityBanner">SECRETS IN SPRITE: 0 | CONNECTORS: GATEWAY-ONLY | CHECKPOINTS RESTORED: ${verdict.restoresExecuted}</div>

  <section class="panel score-panel">
    <div class="score-left">
      <div class="meter-label">SCROOGE-O-METER</div>
      <div class="meter-score">${verdict.score} <span>/ 100</span></div>
      <p class="summary-line">${escapeHtml(verdict.summaryLine)}</p>
      <p class="run-meta">run ${escapeHtml(verdict.runId)} | ${escapeHtml(verdict.timestamp)} | target ${escapeHtml(verdict.targetUrl)} | mode ${escapeHtml(verdict.mode)} | baseline ${escapeHtml(verdict.baselineCheckpointId)}</p>
      <p class="run-meta">connectors: github=${escapeHtml(verdict.connectorsUsed.github)} | pinecone=${escapeHtml(verdict.connectorsUsed.pinecone)} | box=${escapeHtml(verdict.connectorsUsed.box ?? "skipped")} | deepgram=${escapeHtml(verdict.connectorsUsed.deepgram ?? "skipped")} | discord=${escapeHtml(verdict.connectorsUsed.discord)}</p>
      <div id="runSlot"></div>
      <pre id="runLog" class="run-log" hidden></pre>
    </div>
    <div class="score-right">
      <div class="tier-stamp tier-${escapeHtml(verdict.tier)}">${escapeHtml(verdict.tier)}</div>
    </div>
  </section>

  <section class="panel repeat-panel">
    <h2>Pinecone Repeat-Sin Tracker</h2>
    ${repeatSins}
  </section>

  <section class="panel personas-panel">
    <h2>The Three Chaotic Human Personas</h2>
    <div class="persona-grid">${personaCards}</div>
  </section>`;
}

export function readSweaterCss(): string {
  try {
    return fs.readFileSync(path.join(__dirname, "public", "sweater.css"), "utf8");
  } catch {
    return "";
  }
}

export function renderReportHtml(verdict: ScroogeVerdict): string {
  const css = readSweaterCss();
  const body = renderScorecardHtml(verdict, "../");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Scrooge Audit ${escapeHtml(verdict.tier)} (${verdict.score}/100)</title>
    <style>${css}</style>
  </head>
  <body class="sweater">
    <header class="sweater-header">
      <div class="lights" aria-hidden="true">${'<span></span>'.repeat(17)}</div>
      <h1 class="sweater-title">SCROOGE v2026 - NAUGHTY/NICE HUMAN-FAULT AUDITOR</h1>
      <p class="sweater-sub">Ugly Sweater Audit Report | ${escapeHtml(verdict.tier)} | score ${verdict.score}/100</p>
    </header>
    <main class="sweater-main">
      ${body}
    </main>
    <footer class="sweater-footer">Scrooge | Human-Fault Tolerance for the web | Fly.io Hack-mas 2026</footer>
  </body>
</html>`;
}
