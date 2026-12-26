import fs from "node:fs";
import path from "node:path";
import { runCommand } from "../util/process";

export interface CheckpointManager {
  createBaseline(comment: string): Promise<string>;
  restore(checkpointId: string): Promise<void>;
}

export interface CheckpointOptions {
  mode: "sprite" | "local";
  targetUrl: string;
  artifactsDir: string;
  projectRoot?: string;
  /**
   * Name of the separate Sprite that hosts the target app.
   * Never set this to the Sprite that runs the dashboard. Restoring the
   * current Sprite restarts its environment and kills the dashboard process.
   */
  targetSprite?: string;
}

export interface IsolationPlan {
  crossSprite: boolean;
  targetSprite?: string;
  reason: string;
}

// Non-secret overrides used by tests and local stubs.
function spriteBin(): string {
  return process.env.SPRITE_BIN || "sprite";
}

function currentSpriteName(): string | undefined {
  return process.env.SCROOGE_SPRITE_NAME || process.env.SPRITE_NAME || undefined;
}

/**
 * Decides how a baseline restore is allowed to run.
 *
 * Safe path: call `sprite restore -s <targetSprite>` against a different Sprite.
 * Unsafe path (no target, or target equals current Sprite): never run
 * `sprite restore` on the current Sprite. Fall back to an app-level reset.
 */
export function planSpriteIsolation(options: {
  mode: "sprite" | "local";
  targetSprite?: string;
}): IsolationPlan {
  if (options.mode !== "sprite") {
    return { crossSprite: false, reason: "Local mode uses the SQLite snapshot fallback." };
  }

  const target = (options.targetSprite ?? "").trim();
  if (!target) {
    return {
      crossSprite: false,
      reason:
        "No targetSprite is configured. A self restore would restart this Sprite and kill the dashboard process."
    };
  }

  const current = currentSpriteName();
  if (current && current === target) {
    return {
      crossSprite: false,
      targetSprite: target,
      reason: `targetSprite "${target}" is the current Sprite. Restoring it would kill the dashboard process.`
    };
  }

  return {
    crossSprite: true,
    targetSprite: target,
    reason: `Checkpoint and restore target the separate Sprite "${target}". The dashboard Sprite is untouched.`
  };
}

function parseCheckpointId(output: string): string {
  const versionMatch = output.match(/\b(v\d+)\b/);
  const genericMatch = output.match(/checkpoint[^a-zA-Z0-9]*([a-zA-Z0-9_-]+)/i);
  const checkpointId = versionMatch?.[1] ?? genericMatch?.[1];
  if (!checkpointId) {
    throw new Error(`Could not parse checkpoint id from sprite output: ${output.trim()}`);
  }
  return checkpointId;
}

async function resetTarget(targetUrl: string): Promise<boolean> {
  try {
    const response = await fetch(`${targetUrl.replace(/\/+$/, "")}/api/reset`, {
      method: "POST",
      signal: AbortSignal.timeout(3000)
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForHealth(targetUrl: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const healthUrl = `${targetUrl.replace(/\/+$/, "")}/health`;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(healthUrl, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
    } catch {
      // keep waiting
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export function createCheckpointManager(options: CheckpointOptions): CheckpointManager {
  const projectRoot = options.projectRoot ?? process.cwd();
  const demoDb = path.join(projectRoot, "demo-shop", "orders.db");
  const baselineDb = path.join(path.resolve(options.artifactsDir), "baseline.db");
  let warned = false;

  async function snapshotLocalDb(): Promise<void> {
    await resetTarget(options.targetUrl);
    fs.mkdirSync(path.dirname(baselineDb), { recursive: true });
    try {
      if (fs.existsSync(demoDb)) {
        fs.copyFileSync(demoDb, baselineDb);
      }
    } catch (error) {
      console.warn(
        `[checkpoint] local baseline copy skipped: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  async function restoreLocalDb(): Promise<void> {
    try {
      if (fs.existsSync(baselineDb)) {
        fs.copyFileSync(baselineDb, demoDb);
      }
    } catch (error) {
      console.warn(
        `[checkpoint] local restore copy skipped: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    await resetTarget(options.targetUrl);
  }

  function warnSafeFallback(reason: string): void {
    if (warned) return;
    warned = true;
    console.warn(
      `[checkpoint] Destructive self-restore disabled: ${reason} Using the safe app-level reset instead.`
    );
  }

  return {
    async createBaseline(comment: string): Promise<string> {
      const plan = planSpriteIsolation({ mode: options.mode, targetSprite: options.targetSprite });

      if (options.mode === "sprite" && plan.crossSprite && plan.targetSprite) {
        // Create the checkpoint on the separate target Sprite. This Sprite is untouched.
        const { stdout, stderr } = await runCommand(
          spriteBin(),
          ["checkpoint", "create", "-s", plan.targetSprite, "--comment", comment],
          30_000
        );
        return parseCheckpointId(`${stdout}\n${stderr}`);
      }

      if (options.mode === "sprite") {
        // Non-destructive baseline of the current Sprite for the audit record.
        // Restore will never use `sprite restore` on this Sprite.
        try {
          const { stdout, stderr } = await runCommand(
            spriteBin(),
            ["checkpoint", "create", "--comment", comment],
            30_000
          );
          const checkpointId = parseCheckpointId(`${stdout}\n${stderr}`);
          await snapshotLocalDb();
          return checkpointId;
        } catch (error) {
          const err = error as { code?: string };
          if (err.code === "ENOENT") {
            warnSafeFallback("sprite CLI is not present inside this Sprite VM.");
            await snapshotLocalDb();
            return "local-baseline-v1";
          }
          throw error;
        }
      }

      // Local deterministic fallback: clear the shop, snapshot the SQLite file.
      await snapshotLocalDb();
      return "local-baseline-v1";
    },

    async restore(checkpointId: string): Promise<void> {
      const plan = planSpriteIsolation({ mode: options.mode, targetSprite: options.targetSprite });

      if (options.mode === "sprite" && plan.crossSprite && plan.targetSprite) {
        // Restore ONLY the separate target Sprite. The dashboard Sprite keeps running.
        await runCommand(
          spriteBin(),
          ["restore", "-s", plan.targetSprite, checkpointId],
          60_000
        );
        await waitForHealth(options.targetUrl);
        return;
      }

      if (options.mode === "sprite") {
        warnSafeFallback(plan.reason);
      }

      // Safe fallback for local mode and for Sprite mode without isolation.
      await restoreLocalDb();
    }
  };
}
