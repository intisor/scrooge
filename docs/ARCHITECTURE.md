# Architecture

## 1. Purpose and scope

Scrooge is an adversarial **human-fault tolerance** auditor. It does not ask "does the app work for a careful robot?" It asks "does the app survive a tired human?"

Scope:

- Run three scripted human personas against a live web UI with Playwright.
- Observe real DOM state, HTTP status codes, network behavior, and database row counts.
- Rewind the target environment between personas with a whole-filesystem checkpoint.
- Score the experience with a deterministic rubric and publish the verdict through zero-token connectors.
- Show the verdict in a tacky holiday dashboard.

Out of scope for this version:

- General-purpose crawling or fuzzing of arbitrary apps.
- AI-generated test scripts or LLM calls (all behavior is deterministic).
- Storing provider credentials inside the Sprite.

## 2. System context

```mermaid
flowchart TD
    Trigger["CLI / Web UI / GitHub PR Event"] --> Orch["Scrooge Orchestrator (Inside Fly.io Sprite)"]
    Orch --> Boot["Boot Target App (demo-shop or PR app on :4173)"]
    Boot --> CP["sprite checkpoint create --comment scrooge-baseline"]
    CP --> P1["Persona 1: 0000 Bypass Gremlin (Playwright)"]
    P1 --> R1["sprite restore <baseline_id>"]
    R1 --> P2["Persona 2: 3G Double-Clicker (Playwright + CDP Throttle)"]
    P2 --> R2["sprite restore <baseline_id>"]
    R2 --> P3["Persona 3: Mid-Thought Abandoner (Playwright + Reload)"]
    P3 --> Score["Scrooge Scorer + Entropy Analyzer"]
    Score --> GW["Fly.io Sprites Connector Gateway (Zero Tokens in VM)"]
    GW --> GH["GitHub Connector (PR Comment)"]
    GW --> PC["Pinecone Connector (Repeat-Sin Memory)"]
    GW --> DC["Discord Connector (Festive Alert)"]
    Score --> UI["Ugly Sweater Dashboard (:8080)"]
```

Trust boundaries:

| Zone | Contents | Holds secrets? |
| --- | --- | --- |
| Sprite (untrusted) | Orchestrator, Playwright, demo-shop, dashboard, artifacts | No |
| Sprites gateway (control plane) | Provider tokens, OAuth grants, access policy | Yes, encrypted |
| External providers | GitHub, Pinecone, Discord APIs | Provider side |

## 3. Components

### 3.1 CLI (`src/cli.ts`)

Thin entry point with three commands: `demo`, `audit`, and `serve`. It parses flags manually and delegates all work to the orchestrator or web server. No business logic lives in the CLI.

### 3.2 Orchestrator (`src/runner/orchestrator.ts`)

Owns the run lifecycle:

1. Resolve run ID, run directory, and latest directory.
2. Optionally boot `demo-shop` in-process on port 4173 and wait for `/health`.
3. Create the baseline checkpoint.
4. For each persona in `PERSONAS`: run it, attach its relative screenshot path, then restore the baseline and increment `restoresExecuted`.
5. Deduplicate findings and compute the score and tier.
6. Sync Pinecone first so `repeatSins` is available for the markdown and embeds.
7. Post GitHub and Discord audits. Record connector status: `sent`, `skipped`, or `mocked`.
8. Write `verdict.json`, `report.md`, and `report.html` to both the run directory and `artifacts/latest/`.
9. Always close the demo shop in `finally`.

Failure policy: a persona exception is logged and converted to an empty failed report so the run still produces a verdict. A restore failure decrements nothing silently; it is logged and the run continues.

### 3.3 Checkpoint manager (`src/sprite/checkpoint.ts`)

Interface:

```ts
export interface CheckpointManager {
  createBaseline(comment: string): Promise<string>;
  restore(checkpointId: string): Promise<void>;
}
```

- **Sprite mode with a separate target Sprite (`targetSprite` set):** shells out to `sprite checkpoint create -s <targetSprite> --comment <comment>` and `sprite restore -s <targetSprite> <id>`. The baseline ID is parsed from `vN` output. After restore it polls `/health`.
- **Sprite mode without a safe target:** Scrooge refuses destructive self-restore. `createBaseline` still takes a non-destructive checkpoint of the current Sprite for the audit record, but `restore` copies the SQLite snapshot and calls `POST /api/reset`. It never runs `sprite restore` on the Sprite that hosts the dashboard.
- **Local mode:** `createBaseline` calls `POST /api/reset`, then snapshots `demo-shop/orders.db` to `artifacts/baseline.db` and returns `local-baseline-v1`. `restore` copies the snapshot back and calls `POST /api/reset` again so live SQLite connections see a clean table.

### Safer restore flow (why this matters)

`sprite restore` replaces the Sprite's writable filesystem and restarts its environment. Active sessions are terminated. If the orchestrator or dashboard runs in the Sprite that is restored, the dashboard process dies mid-run and the HTTP request is lost.

Scrooge isolates the two roles:

- **Dashboard Sprite (`scrooge`):** runs the web server, orchestrator, and Playwright. It is never restored during an audit.
- **Target Sprite (`scrooge-target`):** runs the app under test and its SQLite database. Every `sprite checkpoint create -s` and `sprite restore -s` targets this Sprite only, so a restore restarts the target app and leaves the dashboard alive.

`planSpriteIsolation()` decides the path for each call:

| Configuration | Create baseline | Restore | Dashboard safe? |
| --- | --- | --- | --- |
| `targetSprite` set and different from the current Sprite | `sprite checkpoint create -s <target>` | `sprite restore -s <target> <id>` + health poll | Yes |
| `targetSprite` not set | `sprite checkpoint create` (current Sprite, non-destructive) + SQLite snapshot | SQLite snapshot copy + `POST /api/reset` | Yes, no self-restore |
| `targetSprite` equals current Sprite (`SCROOGE_SPRITE_NAME` / `SPRITE_NAME`) | `sprite checkpoint create` (current Sprite) + SQLite snapshot | Blocked and logged; SQLite snapshot copy + `POST /api/reset` | Yes, self-restore refused |
| Local mode | `POST /api/reset` + SQLite snapshot | SQLite snapshot copy + `POST /api/reset` | Yes |

This is the core Sprites advantage: the database, files, and any state on disk rewind between personas, so persona 2 does not inherit persona 1's rows and the repeatable baseline is identical every run. Restricting the restore to the target Sprite keeps the dashboard and its API responsive during and after every restore.

### 3.4 Demo target (`demo-shop/`)

ColdLogic Shop is a single-page tailoring order form backed by Express 5 and SQLite (`node:sqlite`). It is started either by the orchestrator (`startDemoShop`) or as a standalone process (`npm run demo:shop`).

Backend traps:

- `POST /api/orders` sleeps 1200 ms and has no idempotency key.
- Non-numeric `amount` returns HTTP 500 with raw internal error text.

Frontend traps:

- Email error and red border appear on the first characters of input.
- Phone `0000` is accepted with no warning.
- Submit button never disables or shows progress.
- No draft persistence in `localStorage`.
- `#serverError` renders raw response text verbatim.

### 3.5 Personas (`src/personas/`)

All personas implement:

```ts
export type PersonaRunner = (ctx: {
  targetUrl: string;
  screenshotPath: string;
}) => Promise<PersonaReport>;
```

Each launches headless Chromium at 1280x800, runs its chaos script, saves a full-page PNG, and closes the browser in `finally`.

| Persona | Script | Findings emitted |
| --- | --- | --- |
| Gremlin | Type `int` in email, submit dummy phone `0000`, reload, submit text amount | `RED_BORDER_OF_SHAME`, `COERCED_DUMMY_ACCEPTED`, `RAW_SERVER_ERROR_LEAKED` |
| Double-Clicker | CDP 3G throttle (600 ms latency, 50 kB/s down, 20 kB/s up), click submit 3 times 150 ms apart, compare `/api/orders` counts | `VOID_STATE_ON_SUBMIT`, `DUPLICATE_WRITE_ON_RETRY` |
| Abandoner | Type name and amount, wait 300 ms, reload, read fields | `DRAFT_WIPED_ON_RELOAD` |

### 3.6 Analysis (`src/analysis/`)

**Entropy and coercion** (`entropy.ts`):

- `shannonEntropy` computes base-2 entropy over trimmed lowercase characters.
- `isSequentialKeyboardOrDigit` detects ascending or descending digit walks and QWERTY row walks.
- `classifyCoercion(input, priorValidationError)` returns `{ coerced, entropy, reason }` with false-positive guards for short names and round numbers.

**Scorer** (`scorer.ts`):

- Starts at 100, subtracts each unique finding penalty, clamps to `[0, 100]`.
- Fixed rubric maps each code to penalty and severity.
- Tier thresholds: `NICE >= 80`, `COAL 45..79`, `KRAMPUS < 45`.

### 3.7 Connectors (`src/connectors/`)

`gateway.ts` is the single choke point:

- `discoverConnector(provider)` runs `sprite-env connectors find <provider>` with a 3 second timeout and extracts the gateway URL.
- On failure it returns `{ available: false, reason, setupLink }`; no throw.
- `saveConnectorPayload` writes the exact payload to `artifacts/<runId>/<provider>-payload.json` and `artifacts/latest/<provider>.json`.
- `postToGateway` sends JSON with **no Authorization header**. The gateway injects credentials.

Provider adapters:

- **GitHub:** `POST <gateway>/repos/<repo>/issues/<pr>/comments` with `{ body: markdown }`. Skipped when repo or PR number is missing.
- **Pinecone:** computes a deterministic 16-dimensional feature vector per finding from `finding.code + persona`, queries for prior matches in this repo, upserts metadata `{ repo, findingCode, persona, timestamp }`. Local fallback keeps `artifacts/pinecone-memory.json` so repeat sins work offline.
- **Discord:** posts an embed with title (`Scrooge Audit: TIER (score/100)`), summary description, color by tier, and top 3 findings.

### 3.8 Dashboard (`src/web/`)

Express server on port 8080 (or `--port`):

- Static `/artifacts` maps to the artifacts directory.
- `GET /api/latest` reads `artifacts/latest/verdict.json`.
- `POST /api/run-demo` runs the orchestrator in-process with `startDemoShop: true`; concurrency guard returns HTTP 409.
- UI is a static HTML + CSS + vanilla JS page: header lights, security banner, Scrooge-O-Meter, tier stamp, run button with step log, repeat-sin tracker, and 3 persona cards with screenshots.

`renderReport.ts` generates both the GitHub markdown and the standalone `report.html` (CSS inlined). The standalone report uses relative screenshot paths so it works from both `artifacts/latest/` and `artifacts/<runId>/`.

## 4. Data flow

```mermaid
sequenceDiagram
    participant UI as Dashboard / CLI
    participant O as Orchestrator
    participant T as Target App
    participant S as Checkpoint Manager
    participant P as Personas
    participant C as Connectors
    UI->>O: runScrooge(config)
    O->>T: start + wait /health
    O->>S: createBaseline("scrooge-baseline")
    S->>T: POST /api/reset (local)
    loop 3 personas
        O->>P: run({ targetUrl, screenshotPath })
        P->>T: Playwright / CDP actions
        P-->>O: PersonaReport + PNG
        O->>S: restore(baselineCheckpointId)
        S->>T: copy baseline.db + POST /api/reset (local)
    end
    O->>O: scoreFindings + dedupe
    O->>C: syncPinecone (query then upsert)
    O->>C: postGitHubAudit + postDiscordAudit
    O->>O: write verdict.json, report.md, report.html
    O-->>UI: ScroogeVerdict
```

## 5. Data contracts

All shared types live in `src/types.ts`: `PersonaId`, `Severity`, `VerdictTier`, `FindingCode`, `FrictionFinding`, `PersonaReport`, `RepeatSinMatch`, `ScroogeVerdict`, and `RunConfig`. Downstream code depends only on these contracts.

Screenshot paths in `PersonaReport` and `FrictionFinding` are relative to the artifacts root in the form `<runId>/<persona>.png`. The dashboard renders them as `/artifacts/<path>`; the standalone report renders them as `../<path>`.

## 6. Local mode vs Sprite mode

| Concern | Local mode | Sprite mode |
| --- | --- | --- |
| Baseline | `POST /api/reset` + copy `orders.db` to `artifacts/baseline.db` | `sprite checkpoint create -s <targetSprite>` when isolated; otherwise current-Sprite checkpoint (record only) + SQLite snapshot |
| Restore | Copy `baseline.db` back + `POST /api/reset` | `sprite restore -s <targetSprite> <id>` + health poll; without a separate target, SQLite snapshot + `POST /api/reset` (never self-restore) |
| Connector discovery | `sprite-env` missing, falls back to payload files | `sprite-env connectors find <provider>` returns gateway URL |
| Connector calls | Payload saved to `artifacts/latest/*.json`, status `mocked` | HTTP POST to gateway with no Authorization header, status `sent` |
| Repeat sins | `artifacts/pinecone-memory.json` | Pinecone query and upsert through gateway |
| Determinism | Fully offline, exit code 0 in CI | Requires Sprite runtime and attached connectors |

## 7. Design decisions

1. **In-process demo shop.** Starting demo-shop via an exported function avoids orphaned child processes on Windows and makes the e2e test deterministic. The file remains directly runnable.
2. **Built-in `node:sqlite`.** Removes native build steps for `better-sqlite3`, keeping `npm install` fast on any machine and in a Sprite.
3. **Local fallback is a first-class path.** Every connector and checkpoint operation degrades to a deterministic local behavior so the whole product is testable without cloud accounts.
4. **No LLM dependency.** Every persona action, finding code, penalty, and tier is fixed. A hackathon demo cannot flake on a model response.
5. **Single scorer source of truth.** Rubric penalties and severities are defined once in `RUBRIC` and reused by personas, tests, and reports.

## 8. Known limits and future work

- Cross-Sprite restore requires the `sprite` CLI to have org access to the target Sprite from wherever the audit runs. If the dashboard Sprite cannot control another Sprite, run `scrooge audit --mode=sprite --target-sprite scrooge-target` from a workstation or a runner Sprite with CLI access, and keep the dashboard Sprite read-only.
- The dashboard's **Run Scrooge Demo Now** button starts the built-in demo-shop inside the dashboard Sprite. Without a configured target Sprite it uses the safe app-level reset path. Use the CLI `audit` command with `--target-sprite` for weighted whole-VM checkpoint/restore against a separate target Sprite.
- Persona selectors are tuned for form-shaped UIs (`#customerName`, `#email`, `#phone`, `#amount`, `#submitBtn`). Auditing arbitrary apps requires per-app selector profiles.
- Discord channel routing uses the `DISCORD_CHANNEL_ID` name or the `scrooge-audits` default; configure the connector policy for the real channel.
- The dashboard shows the latest run only; history is available through the Pinecone repeat-sin data and run directories.
