# Engineering Handbook

This document defines how Scrooge is built, changed, checked, and released.

## 1. Principles

1. **Determinism first.** No LLM calls, no random behavior in scoring, no network dependency for local mode.
2. **Contracts over coupling.** Shared types live in `src/types.ts`; modules talk through those interfaces.
3. **Degrade cleanly.** Missing connectors, missing Sprite CLI, and target errors must never crash a run.
4. **Zero secrets in the Sprite.** Code never reads `GITHUB_TOKEN`, `PINECONE_API_KEY`, or `DISCORD_WEBHOOK_URL`.
5. **Evidence or it did not happen.** Every finding carries concrete DOM text, HTTP status, or row counts.
6. **Small, strict modules.** One responsibility per file; strict TypeScript with no `any` leakage.

## 2. Stack and tooling

| Concern | Choice | Why |
| --- | --- | --- |
| Runtime | Node.js 22.5+ (tested on Node 24) | Built-in `node:sqlite`, modern `fetch`, `AbortSignal.timeout` |
| Language | TypeScript strict, ESM | Explicit contracts, no emit for dev |
| Execution | `tsx` | Runs TS directly for CLI, server, and demo shop |
| HTTP | Express 5 | Simple static + JSON API for demo shop and dashboard |
| Database | `node:sqlite` (`DatabaseSync`) | No native compilation, single file for checkpoint copy |
| Browser automation | Playwright (Chromium) | Reliable DOM control plus CDP network throttling |
| Tests | Vitest | Fast unit tests and long-timeout e2e |
| Build check | `tsc --noEmit` | Type correctness without a bundler step |

## 3. Repository layout

```text
src/
  types.ts                 shared contracts (single source of truth)
  cli.ts                   argument parsing and command dispatch only
  analysis/entropy.ts      pure functions for coercion detection
  analysis/scorer.ts       rubric, dedupe, score, tier
  sprite/checkpoint.ts     checkpoint interface + sprite/local implementations
  personas/index.ts        registry and PersonaRunner type
  personas/gremlin.ts      persona 1
  personas/doubleclicker.ts persona 2
  personas/abandoner.ts    persona 3
  connectors/gateway.ts    sprite-env discovery, payload fallback, gateway POST
  connectors/github.ts     PR comment adapter
  connectors/pinecone.ts   feature vectors, query/upsert, local memory
  connectors/discord.ts    verdict embed adapter
  runner/orchestrator.ts   run lifecycle
  util/process.ts          CLI runner (Node-script stubs supported)
  web/server.ts            dashboard Express server
  web/renderReport.ts      markdown + standalone HTML report
  web/public/              dashboard HTML and sweater CSS
demo-shop/                 target app with deliberate traps
tests/                     unit and e2e tests
docs/                      this documentation set
artifacts/                 generated output (gitignored)
```

## 4. Coding standards

- **Strict TypeScript.** `tsc --noEmit` must pass. Avoid `any`; use `unknown` plus narrowing at boundaries.
- **ESM imports.** Relative imports are extensionless and resolved by `tsx` and Vitest (`moduleResolution: "Bundler"`).
- **Named exports.** Default exports are reserved for tests if needed. The CLI is the only side-effecting entry module.
- **Pure analysis.** `entropy.ts` and `scorer.ts` have no I/O and no environment access so they are trivially testable.
- **Error handling.** Personas catch errors, log with a `[persona]` prefix, and still return a `PersonaReport`. Connectors catch gateway errors and fall back to saved payloads. The CLI exits non-zero only for fatal orchestration errors.
- **Resource cleanup.** Every Playwright browser closes in `finally`; demo shop closes in `finally`; temp state is per run ID.
- **Paths.** Use `path.join`/`path.resolve`. Screenshot paths stored in verdicts are forward-slash relative to the artifacts root.
- **No em dashes in generated user copy.** Verdict text, PR comments, and Discord messages use hyphens, commas, and colons only. The PRD requires this, and the code strings follow it.
- **Console logging.** Prefix module logs with `[scrooge]`, `[connectors]`, `[persona]`, `[demo-shop]`, or `[checkpoint]`.

## 5. Module contracts

### Analysis

- `shannonEntropy(input: string): number` returns 0 for empty/whitespace input.
- `isSequentialKeyboardOrDigit(input: string): boolean` requires at least 4 characters.
- `classifyCoercion(input, priorValidationError)` applies triggers in this order: repeated character (length >= 3), sequential walk, low-entropy after prior validation error.
- `scoreFindings(findings)` dedupes by code, sums penalties, clamps to 0 to 100, returns `{ score, tier, summaryLine, penaltyApplied, uniqueFindings }`.

### CheckpointManager

- `createBaseline(comment)` never returns an empty string; sprite mode throws if the ID cannot be parsed.
- `restore(id)` is best-effort for the SQLite copy but always attempts `POST /api/reset` in local mode.
- In sprite mode, `planSpriteIsolation()` gates every destructive call. `sprite restore -s <targetSprite> <id>` runs only when `targetSprite` is set and is not the current Sprite (`SCROOGE_SPRITE_NAME` / `SPRITE_NAME`). Otherwise restore uses the SQLite snapshot plus `POST /api/reset` and logs that self-restore is disabled. No code path runs `sprite restore` on the dashboard Sprite.
- `SPRITE_BIN` overrides the `sprite` executable path. It is non-secret and is used by local stubs and tests.

### PersonaRunner

- Input: `{ targetUrl, screenshotPath }`.
- Output: `PersonaReport` with `passed === (findings.length === 0)`.
- Always writes the PNG to `screenshotPath` when navigation succeeds.

### Connectors

- Discovery never throws; returns `{ available, gatewayUrl?, reason?, setupLink? }`.
- `SPRITE_ENV_BIN` overrides the `sprite-env` executable path (non-secret, used by local gateway stubs and tests). A Node script path (`.js`, `.mjs`, `.cjs`) runs through the current Node binary via `runCommand`.
- `postToGateway` never sends an `Authorization` header.
- Every connector result is one of `sent`, `skipped`, or `mocked`.
- Mocked runs always write `artifacts/<runId>/<provider>-payload.json` and `artifacts/latest/<provider>.json`.

### Web server

- `POST /api/run-demo` is guarded against concurrent runs with HTTP 409.
- `GET /api/latest` returns `{ empty: true }` when no run exists.
- Static artifacts are served from `/artifacts`.

## 6. Change workflow

1. Update the contract in `src/types.ts` first if the change crosses modules.
2. Implement the change in the owning module.
3. Update or add focused tests in `tests/`.
4. Run `npm run typecheck`, then `npm test`.
5. Run `npm run demo` to confirm the full local flow and artifacts.
6. If UI changed, open `npm run serve` and click **Run Scrooge Demo Now**.
7. Update docs in `docs/` when behavior, contracts, or deployment steps change.

## 7. Definition of Done

A change is done when:

- `npm run typecheck` exits 0.
- `npm test` exits 0 (entropy, scorer, and e2e demo).
- `npm run demo` prints a verdict and writes `artifacts/latest/verdict.json` and `report.html`.
- The dashboard loads, the button completes a run, and 3 screenshots render.
- Generated user copy contains no em dash.
- No secret names are read from the environment anywhere in `src/`.

## 8. Adding a new persona

1. Add the persona ID to `PersonaId` in `src/types.ts`.
2. Add finding codes and rubric entries in `src/analysis/scorer.ts` if needed.
3. Create `src/personas/<name>.ts` exporting a `PersonaRunner`.
4. Register it in `PERSONAS` in `src/personas/index.ts`.
5. Add traps to `demo-shop/` only if the persona needs a deterministic target.
6. Extend `tests/e2e-demo.test.ts` and `docs/ARCHITECTURE.md`.

The orchestrator automatically restores the baseline after the new persona.

## 9. Adding a connector

1. Extend `ConnectorProvider` in `src/connectors/gateway.ts`.
2. Add `src/connectors/<provider>.ts` using `discoverConnector`, `postToGateway`, and `saveConnectorPayload`.
3. Add a status field to `ScroogeVerdict.connectorsUsed`.
4. Call it from the orchestrator and render its status in markdown and dashboard.
5. Document the provider path and payload format.

## 10. Performance and reliability notes

- A full demo run takes roughly 12 to 20 seconds: three browser launches, two 1200 ms backend sleeps, and a 5.5 s settle window for throttled duplicate submits.
- E2E timeout is 180 s to tolerate cold Chromium start.
- Vitest runs files serially (`fileParallelism: false`, `maxWorkers: 1`) because the demo shop binds fixed port 4173 and one SQLite file.
- Ports: demo shop 4173, dashboard 8080, both bound to loopback in local use and 0.0.0.0 for the dashboard in Sprite deployments.
- Stub testing: `tests/checkpoint.test.ts` injects a fake `sprite` via `SPRITE_BIN`. `tests/gateway-stub.test.ts` injects a fake `sprite-env` via `SPRITE_ENV_BIN` that prints a local gateway URL, and a local HTTP server records every gateway request. Both stubs live in the system temp folder and are removed after the tests.
