import fs from "node:fs";
import path from "node:path";
import type { ScroogeVerdict } from "../types";
import { discoverConnector, logConnectorFallback, saveConnectorPayload } from "./gateway";

export interface BoxArchiveInput {
  verdict: ScroogeVerdict;
  runDir: string;
  artifactsDir: string;
}

export interface BoxArchiveResult {
  status: "sent" | "skipped" | "mocked";
  folderId?: string;
  uploadedFiles: string[];
  reason?: string;
}

async function ensureFolder(gatewayUrl: string, name: string, parentId = "0"): Promise<string> {
  const base = gatewayUrl.replace(/\/+$/, "");
  const createRes = await fetch(`${base}/2.0/folders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, parent: { id: parentId } }),
    signal: AbortSignal.timeout(15_000)
  });

  if (createRes.ok) {
    const body = (await createRes.json()) as { id: string };
    return body.id;
  }

  // 409 conflict: folder already exists, reuse its ID.
  if (createRes.status === 409) {
    const body = (await createRes.json()) as {
      context_info?: { conflicts?: Array<{ id?: string }> };
    };
    const existingId = body.context_info?.conflicts?.[0]?.id;
    if (existingId) return existingId;
  }

  const text = await createRes.text().catch(() => "");
  throw new Error(`Box folder "${name}" failed (HTTP ${createRes.status}): ${text.slice(0, 180)}`);
}

async function uploadFile(
  gatewayUrl: string,
  folderId: string,
  filePath: string,
  fileName: string
): Promise<boolean> {
  const base = gatewayUrl.replace(/\/+$/, "");
  const bytes = fs.readFileSync(filePath);
  const form = new FormData();
  // Box requires `attributes` to precede `file` in multipart uploads.
  form.append("attributes", JSON.stringify({ name: fileName, parent: { id: folderId } }));
  form.append("file", new Blob([bytes]), fileName);

  const res = await fetch(`${base}/upload/files/content`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(25_000)
  });
  return res.ok;
}

/**
 * Archives Scrooge's audit artifacts (HTML, Markdown, JSON, WAV voice roast,
 * and persona screenshots) to Box through the zero-token Sprites gateway.
 */
export async function archiveToBox(input: BoxArchiveInput): Promise<BoxArchiveResult> {
  const candidates = [
    "verdict.json",
    "report.html",
    "report.md",
    "verdict.wav",
    "gremlin.png",
    "doubleclicker.png",
    "abandoner.png"
  ].filter((name) => fs.existsSync(path.join(input.runDir, name)));

  const discovery = await discoverConnector("box");
  if (!discovery.available || !discovery.gatewayUrl) {
    logConnectorFallback("box", discovery);
    saveConnectorPayload(input.artifactsDir, input.runDir, "box", {
      runId: input.verdict.runId,
      folder: `/Scrooge Audits/${input.verdict.runId}`,
      files: candidates
    });
    return { status: "mocked", uploadedFiles: [], reason: discovery.reason };
  }

  try {
    const rootId = await ensureFolder(discovery.gatewayUrl, "Scrooge Audits", "0");
    const runFolderId = await ensureFolder(discovery.gatewayUrl, input.verdict.runId, rootId);
    const uploadedFiles: string[] = [];

    for (const fileName of candidates) {
      const ok = await uploadFile(
        discovery.gatewayUrl,
        runFolderId,
        path.join(input.runDir, fileName),
        fileName
      );
      if (ok) uploadedFiles.push(fileName);
    }

    if (uploadedFiles.length > 0) {
      return { status: "sent", folderId: runFolderId, uploadedFiles };
    }

    logConnectorFallback("box", { available: false, reason: "Zero files uploaded to Box." });
    return { status: "mocked", folderId: runFolderId, uploadedFiles };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    logConnectorFallback("box", { available: false, reason: msg });
    saveConnectorPayload(input.artifactsDir, input.runDir, "box", {
      runId: input.verdict.runId,
      folder: `/Scrooge Audits/${input.verdict.runId}`,
      files: candidates,
      error: msg
    });
    return { status: "mocked", uploadedFiles: [], reason: msg };
  }
}
