import fs from "node:fs";
import path from "node:path";
import type { FindingCode, FrictionFinding, RepeatSinMatch } from "../types";
import {
  discoverConnector,
  logConnectorFallback,
  postToGateway,
  saveConnectorPayload
} from "./gateway";

export interface PineconeSyncInput {
  runId: string;
  repo?: string;
  timestamp: string;
  findings: FrictionFinding[];
  runDir: string;
  artifactsDir: string;
}

export interface PineconeSyncResult {
  status: "sent" | "skipped" | "mocked";
  repeatSins: RepeatSinMatch[];
  reason?: string;
}

interface MemoryEntry {
  count: number;
  lastSeenAt: string;
}

type MemoryStore = Record<string, Record<string, MemoryEntry>>;

/**
 * Deterministic 16-dimensional feature vector derived from finding code and
 * persona. No external embedding API key is needed.
 */
export function featureVector(findingCode: string, persona: string): number[] {
  const text = `${findingCode}:${persona}`;
  const dims: number[] = [];
  for (let dim = 0; dim < 16; dim++) {
    let hash = (2166136261 ^ (dim * 2654435761)) >>> 0;
    for (const ch of text) {
      hash ^= ch.charCodeAt(0);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    dims.push(((hash % 2001) - 1000) / 1000);
  }
  const norm = Math.sqrt(dims.reduce((sum, value) => sum + value * value, 0)) || 1;
  return dims.map((value) => Number((value / norm).toFixed(6)));
}

function memoryPath(artifactsDir: string): string {
  return path.join(path.resolve(artifactsDir), "pinecone-memory.json");
}

function readMemory(artifactsDir: string): MemoryStore {
  try {
    const raw = fs.readFileSync(memoryPath(artifactsDir), "utf8");
    const parsed = JSON.parse(raw) as MemoryStore;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeMemory(artifactsDir: string, store: MemoryStore): void {
  const file = memoryPath(artifactsDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(store, null, 2), "utf8");
}

function uniqueCodes(findings: FrictionFinding[]): FindingCode[] {
  return [...new Set(findings.map((finding) => finding.code))];
}

function localRepeatSins(
  memory: MemoryStore,
  scope: string,
  findings: FrictionFinding[]
): RepeatSinMatch[] {
  const scopeMemory = memory[scope] ?? {};
  const matches: RepeatSinMatch[] = [];
  for (const code of uniqueCodes(findings)) {
    const entry = scopeMemory[code];
    if (entry && entry.count >= 1) {
      matches.push({
        findingCode: code,
        previousCount: entry.count,
        lastSeenAt: entry.lastSeenAt
      });
    }
  }
  return matches;
}

function recordLocalMemory(
  memory: MemoryStore,
  scope: string,
  findings: FrictionFinding[],
  timestamp: string
): void {
  const scopeMemory = memory[scope] ?? {};
  for (const code of uniqueCodes(findings)) {
    const prev = scopeMemory[code];
    scopeMemory[code] = {
      count: (prev?.count ?? 0) + 1,
      lastSeenAt: timestamp
    };
  }
  memory[scope] = scopeMemory;
}

/**
 * Recalls repeat sins from Pinecone (or local fallback memory), then upserts
 * this run's findings with metadata { repo, findingCode, persona, timestamp }.
 */
export async function syncPinecone(input: PineconeSyncInput): Promise<PineconeSyncResult> {
  const scope = input.repo || "local";
  const codes = uniqueCodes(input.findings);
  const discovery = await discoverConnector("pinecone");
  const memory = readMemory(input.artifactsDir);

  let repeatSins: RepeatSinMatch[] = [];
  const gatewayUrl = discovery.available ? discovery.gatewayUrl : undefined;

  if (gatewayUrl) {
    const indexName = process.env.PINECONE_INDEX || "scrooge-sins";
    // Query the gateway for past fingerprints of the same finding codes in this repo.
    const seen = new Map<FindingCode, { count: number; lastSeenAt: string }>();
    for (const code of codes) {
      const finding = input.findings.find((item) => item.code === code)!;
      const queryPayload = {
        vector: featureVector(finding.code, finding.persona),
        topK: 50,
        includeMetadata: true,
        filter: { repo: { $eq: scope } }
      };
      let query = await postToGateway(gatewayUrl, `indexes/${indexName}/query`, queryPayload);
      if (!query.ok && (query.status === 404 || query.status === 405)) {
        query = await postToGateway(gatewayUrl, "query", queryPayload);
      }

      if (query.ok) {
        try {
          const body = JSON.parse(query.text) as {
            matches?: Array<{ metadata?: { findingCode?: string; lastSeenAt?: string; timestamp?: string } }>;
          };
          for (const match of body.matches ?? []) {
            const matchCode = match.metadata?.findingCode as FindingCode | undefined;
            if (!matchCode || matchCode !== code) continue;
            const seenAt = match.metadata?.lastSeenAt ?? match.metadata?.timestamp ?? new Date(0).toISOString();
            const prior = seen.get(code) ?? { count: 0, lastSeenAt: seenAt };
            prior.count += 1;
            if (seenAt > prior.lastSeenAt) prior.lastSeenAt = seenAt;
            seen.set(code, prior);
          }
        } catch {
          // malformed gateway response, treat as no match
        }
      }
    }

    for (const [findingCode, entry] of seen.entries()) {
      if (entry.count >= 1) {
        repeatSins.push({ findingCode, previousCount: entry.count, lastSeenAt: entry.lastSeenAt });
      }
    }
  } else {
    logConnectorFallback("pinecone", discovery);
    repeatSins = localRepeatSins(memory, scope, input.findings);
  }

  // Upsert this run's findings (or save the exact payload when offline).
  const vectors = input.findings.map((finding, index) => ({
    id: `${input.runId}-${finding.code}-${index}`,
    values: featureVector(finding.code, finding.persona),
    metadata: {
      repo: scope,
      findingCode: finding.code,
      persona: finding.persona,
      timestamp: input.timestamp
    }
  }));

  if (gatewayUrl) {
    if (vectors.length === 0) {
      return { status: "sent", repeatSins };
    }
    const indexName = process.env.PINECONE_INDEX || "scrooge-sins";
    let upsert = await postToGateway(gatewayUrl, `indexes/${indexName}/vectors/upsert`, { vectors });
    if (!upsert.ok && (upsert.status === 404 || upsert.status === 405)) {
      upsert = await postToGateway(gatewayUrl, "vectors/upsert", { vectors });
    }
    if (upsert.ok) {
      return { status: "sent", repeatSins };
    }
    logConnectorFallback("pinecone", {
      available: false,
      reason: `Upsert failed (HTTP ${upsert.status}): ${upsert.text.slice(0, 200)}`
    });
    saveConnectorPayload(input.artifactsDir, input.runDir, "pinecone", {
      runId: input.runId,
      operation: "vectors/upsert",
      vectors
    });
  } else {
    saveConnectorPayload(input.artifactsDir, input.runDir, "pinecone", {
      runId: input.runId,
      operation: "vectors/upsert",
      vectors
    });
  }

  recordLocalMemory(memory, scope, input.findings, input.timestamp);
  writeMemory(input.artifactsDir, memory);

  return { status: "mocked", repeatSins, reason: discovery.reason };
}
