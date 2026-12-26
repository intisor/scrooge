import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface CommandResult {
  stdout: string;
  stderr: string;
}

/**
 * Runs a CLI command and returns stdout/stderr.
 * A path to a Node script (.js, .mjs, .cjs) runs with the current Node binary.
 * This lets tests and local stubs replace Sprite CLIs on every platform.
 */
export async function runCommand(
  bin: string,
  args: string[],
  timeoutMs: number
): Promise<CommandResult> {
  const isNodeScript = /\.(c|m)?js$/i.test(bin);
  const command = isNodeScript ? process.execPath : bin;
  const commandArgs = isNodeScript ? [bin, ...args] : args;
  const { stdout, stderr } = await execFileAsync(command, commandArgs, { timeout: timeoutMs });
  return { stdout: String(stdout), stderr: String(stderr) };
}
