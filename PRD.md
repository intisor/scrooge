# PRD: Scrooge — The Adversarial Human-Fault Tolerance PR Agent

> **Execution Contract:** This document is a complete, unambiguous engineering specification. Every file path, data contract, CLI flag, persona script, scoring rule, connector interface, UI detail, and verification command is defined explicitly. The implementing agent must execute this spec directly without inventing undocumented scope or changing contracts.

---

## 1. Executive Summary & Hackathon Strategy

- **Project Name:** `scrooge`
- **Target Event:** Fly.io **Hack-mas** (Saturday, Dec 26, 2026 – Friday, Jan 1, 2027, 23:59 PST)
- **Target Prizes:**
  1. **Grand Prize (\$2,500):** Proves Fly.io Sprites' unique superpowers—**hardware-isolated Linux microVMs**, **whole-VM checkpoint & restore**, and **zero-token Sprites Connectors**—on a problem that cannot be solved safely on serverless Lambdas.
  2. **The Ugliest Sweater Award (\$1,000):** Delivered with an intentionally, gloriously tacky 90s knitted-holiday-sweater web dashboard, blinking fairy-light borders, and a Dickensian *Naughty / Coal / Krampus* audit report.
  3. **Partner Prizes (Pinecone):** Uses the **Pinecone** connector to persist historical UX/friction "sin fingerprints" across runs so Scrooge remembers repeat offenses (*"You shipped this exact Red Border of Shame 3 PRs ago"*).
- **Core Premise (Human-Fault Tolerance / PLSE):**
  Traditional CI tests verify whether software works for rational robots. **Scrooge** boots a target web app inside a Fly.io Sprite, takes a clean **Sprite checkpoint**, unleashes **3 chaotic human personas** (using Playwright + CDP network throttling) against the live UI, **restores the checkpoint between every persona** so each test runs against a pristine filesystem/database, and posts a brutally honest **Naughty / Nice Audit** back to GitHub and Discord—while **never holding a single API key or OAuth token inside the Sprite**.

---

## 2. Non-Negotiable Constraints

1. **Zero Secrets in the Sprite:** GitHub, Pinecone, and Discord calls MUST go through Fly.io Sprites Connectors (`sprite-env connectors find <provider>` / Sprites gateway). Never hardcode API tokens or require raw `.env` secrets on the Sprite in production mode.
2. **Local Deterministic Mode:** Every connector and the Sprite checkpoint wrapper MUST support a `--mode=local` fallback (using local SQLite file copy/restore + console/JSON output) so the full test suite and demo run deterministically offline during development and CI.
3. **Zero Flakiness for Demo:** The repository MUST include a self-contained target web app (`demo-shop/`) containing **4 deliberate "Cold Logic" traps** so judges and demo recordings see all 3 personas catch real bugs every single time.
4. **Runtime Stack:** Node.js 22+ / TypeScript (strict mode), Playwright (Chromium), Express, SQLite (`better-sqlite3` or Node 22 built-in `node:sqlite`), Vitest.
5. **No Em Dashes in Generated User Copy:** All Scrooge verdict text, GitHub PR comments, and Discord messages use clean punctuation (hyphens, colons, commas—no `—`).

---

## 3. Exact Repository Structure

Create every file at these exact paths under `c:\Users\HomePC\Desktop\Coded\scrooge\`:

```text
scrooge/
├── PRD.md                                # This specification
├── package.json                          # Dependencies & scripts
├── tsconfig.json                         # Strict TypeScript config
├── vitest.config.ts                      # Vitest test runner config
├── .gitignore                            # Ignore node_modules, dist, artifacts, *.db
├── README.md                             # Setup, Sprite deployment, Hack-mas demo guide
├── demo-shop/                            # Built-in target app with 4 deliberate Cold Logic traps
│   ├── server.ts                         # Express + SQLite app on port 4173
│   └── public/
│       └── index.html                    # Single-page order form with the 4 traps
├── src/
│   ├── types.ts                          # All shared TypeScript interfaces & enums
│   ├── cli.ts                            # CLI entrypoint: demo | audit | serve
│   ├── analysis/
│   │   ├── entropy.ts                    # Shannon entropy + sequential-delta coercion detector
│   │   └── scorer.ts                     # Deterministic 0-100 Scrooge Score + Naughty/Nice rubric
│   ├── sprite/
│   │   └── checkpoint.ts                 # Sprite CLI checkpoint/restore wrapper + local fallback
│   ├── personas/
│   │   ├── index.ts                      # Persona registry
│   │   ├── gremlin.ts                    # Persona 1: The "0000" Bypass Gremlin
│   │   ├── doubleclicker.ts              # Persona 2: The 3G Double-Clicker
│   │   └── abandoner.ts                  # Persona 3: The Mid-Thought Abandoner
│   ├── connectors/
│   │   ├── gateway.ts                    # Sprites connector discovery (`sprite-env`) & HTTP helper
│   │   ├── github.ts                     # Posts Naughty/Nice PR comment via GitHub connector
│   │   ├── pinecone.ts                   # Upserts & queries repeat-sin fingerprints via Pinecone connector
│   │   └── discord.ts                    # Posts festive verdict card via Discord connector
│   ├── runner/
│   │   └── orchestrator.ts               # Boots app -> baseline checkpoint -> 3 personas w/ restore -> verdict
│   └── web/
│       ├── server.ts                     # Express dashboard server on port 8080 (`sprite-env service register`)
│       ├── renderReport.ts               # Generates Markdown (GitHub) + Ugly Sweater HTML scorecard
│       └── public/
│           ├── index.html                # Live Ugly Sweater Control Panel
│           └── sweater.css               # Gloriously tacky knitted holiday sweater CSS
└── tests/
    ├── entropy.test.ts                   # Coercion & false-positive unit tests
    ├── scorer.test.ts                    # Scrooge scoring & verdict tier unit tests
    └── e2e-demo.test.ts                  # Full end-to-end Scrooge run against demo-shop
```

---

## 4. Architecture & Sprite Topology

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

### Zero-Token Security Guarantee
- Inside the Sprite, `process.env` contains **NO** `GITHUB_TOKEN`, `PINECONE_API_KEY`, or `DISCORD_WEBHOOK_URL`.
- `src/connectors/gateway.ts` invokes `sprite-env connectors find <provider>` (e.g. `github`, `pinecone`, `discord`) to discover the gateway endpoint.
- If a connector is not attached, `gateway.ts` prints the Fly.io setup link returned by `sprite-env` and falls back to saving the payload to `artifacts/latest/<provider>.json` without crashing the run.
- The Ugly Sweater UI explicitly displays a live security badge: **`SECRETS HELD IN SPRITE: 0 (GATEWAY ONLY)`**.

---

## 5. Exact Data Contracts (`src/types.ts`)

Implement these exact TypeScript types:

```ts
export type PersonaId = "gremlin" | "doubleclicker" | "abandoner";

export type Severity = "critical" | "high" | "medium" | "low";

export type VerdictTier = "NICE" | "COAL" | "KRAMPUS";

export type FindingCode =
  | "RED_BORDER_OF_SHAME"       // Error shown mid-typing (< 4 chars)
  | "COERCED_DUMMY_ACCEPTED"    // App accepted "0000" / "asdf" to bypass strict required field
  | "RAW_SERVER_ERROR_LEAKED"   // 500 or raw stack trace/JSON error surfaced to user
  | "DUPLICATE_WRITE_ON_RETRY"  // Double/triple click on slow 3G created duplicate DB rows
  | "VOID_STATE_ON_SUBMIT"      // No loading/disabled state during >1s network submit
  | "DRAFT_WIPED_ON_RELOAD";    // Refreshing mid-form wiped all user input silently

export interface FrictionFinding {
  code: FindingCode;
  persona: PersonaId;
  severity: Severity;
  title: string;
  evidence: string;             // Concrete observed DOM text, HTTP status, or row count
  recommendation: string;       // Concrete PLSE architectural fix
  penaltyPoints: number;        // Deducted from 100
  screenshotPath?: string;      // Relative path in artifacts/<runId>/
}

export interface PersonaReport {
  persona: PersonaId;
  displayName: string;
  durationMs: number;
  passed: boolean;
  findings: FrictionFinding[];
  screenshotPath?: string;
}

export interface RepeatSinMatch {
  findingCode: FindingCode;
  previousCount: number;
  lastSeenAt: string;
}

export interface ScroogeVerdict {
  runId: string;
  timestamp: string;
  targetUrl: string;
  repo?: string;
  prNumber?: number;
  mode: "sprite" | "local";
  baselineCheckpointId: string;
  restoresExecuted: number;
  score: number;                // 0..100
  tier: VerdictTier;            // >=80 NICE, 45..79 COAL, <45 KRAMPUS
  summaryLine: string;
  personas: PersonaReport[];
  findings: FrictionFinding[];
  repeatSins: RepeatSinMatch[];
  connectorsUsed: {
    github: "sent" | "skipped" | "mocked";
    pinecone: "sent" | "skipped" | "mocked";
    discord: "sent" | "skipped" | "mocked";
  };
}

export interface RunConfig {
  targetUrl: string;            // Default: http://127.0.0.1:4173
  mode: "sprite" | "local";
  artifactsDir: string;         // Default: ./artifacts
  repo?: string;                // e.g. "intisor/scrooge"
  prNumber?: number;
  startDemoShop?: boolean;      // True for `scrooge demo`
}
```

---

## 6. Built-In Demo Target App (`demo-shop/`)

Purpose: Provide a realistic neighborhood tailoring / shop order form (`"ColdLogic Shop"`) with **4 deliberate, realistic Cold Logic traps** that Scrooge's 3 personas catch 100% deterministically.

### Backend (`demo-shop/server.ts`)
- Runs on `http://127.0.0.1:4173` (configurable via `DEMO_PORT`).
- Uses SQLite database at `demo-shop/orders.db` with table:
  ```sql
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    amount REAL NOT NULL,
    created_at TEXT NOT NULL
  );
  ```
- Endpoints:
  1. `GET /health` -> `200 OK` `{ "ok": true }`
  2. `GET /api/orders` -> returns `{ "count": number, "orders": [...] }`
  3. `POST /api/orders` ->
     - Intentionally sleeps **1200ms** (simulates realistic slow backend / network).
     - Intentionally has **NO idempotency key** (so double-clicks insert duplicate rows!).
     - If `amount` is not a pure finite number (e.g. `"Aunty Bola (owes 5k)"`), intentionally returns **HTTP 500** with raw error text: `"InternalServerError: SQLITE_MISMATCH expected REAL for amount, got string at OrderController.create (server.ts:42)"`.
     - Otherwise inserts the row and returns `201 Created`.
  4. `POST /api/reset` -> clears `orders` table (helper for local fallback reset when not running inside a Fly Sprite).

### Frontend (`demo-shop/public/index.html`)
- Form with 4 inputs: `#customerName`, `#email`, `#phone` (marked `required`), `#amount`, and submit button `#submitBtn`.
- **Trap 1 (Red Border of Shame):** `#email` has an `oninput` listener that immediately renders `#emailError` (`"INVALID EMAIL ADDRESS"`) in red (`border-color: red`) after just 1–3 characters (e.g. `"int"`).
- **Trap 2 (Coerced Dummy Accepted):** `#phone` is `required`, but accepts `"0000"` without warning or draft-mode escape hatch.
- **Trap 3 (Void State & Duplicate Submit):** Clicking `#submitBtn` does NOT disable the button or show a saving state during the 1200ms request, allowing impatient users to fire 3 duplicate `POST /api/orders` calls.
- **Trap 4 (No Draft Persistence):** Zero `localStorage` draft saving—reloading the page wipes all typed values silently.
- **Trap 5 (Raw 500 Leak):** On non-2xx response from `/api/orders`, renders the raw server error text verbatim inside `#serverError`.

---

## 7. Analysis Modules (`src/analysis/`)

### 7.1 `src/analysis/entropy.ts` — Coercion & Dummy-Data Detector
Implement these exact exported functions:
1. `shannonEntropy(input: string): number`
   - Computes base-2 Shannon entropy $H = -\sum p_i \log_2(p_i)$ over characters of `input.trim().toLowerCase()`. Returns `0` for empty string.
2. `isSequentialKeyboardOrDigit(input: string): boolean`
   - Returns `true` if cleaned string matches sequential ascending/descending digits (`1234`, `4321`, `123456`) or common QWERTY walks (`asdf`, `qwer`, `zxcv`).
3. `classifyCoercion(input: string, priorValidationError: boolean): { coerced: boolean; entropy: number; reason: string }`
   - **False-positive guards (MUST pass unit tests):**
     - Real short names (`"Ada"`, `"John"`) -> `coerced: false`
     - Real round numbers (`"5000"`, `"10000"`) when `priorValidationError === false` -> `coerced: false`
   - **Coerced triggers:**
     - Repeated single character of length ≥ 3 (`"0000"`, `"aaaa"`, `"..."`) -> `coerced: true` (`entropy === 0`)
     - `isSequentialKeyboardOrDigit(input)` is `true` -> `coerced: true`
     - `priorValidationError === true` AND `entropy < 1.0` AND `input.trim().length >= 3` -> `coerced: true`

### 7.2 `src/analysis/scorer.ts` — Deterministic Scrooge Scoring Rubric
- Start at `100` points.
- Subtract `finding.penaltyPoints` for each unique finding (clamped to `[0, 100]`):
  - `DUPLICATE_WRITE_ON_RETRY`: `-30` (`critical`)
  - `RAW_SERVER_ERROR_LEAKED`: `-25` (`high`)
  - `DRAFT_WIPED_ON_RELOAD`: `-20` (`high`)
  - `COERCED_DUMMY_ACCEPTED`: `-15` (`medium`)
  - `RED_BORDER_OF_SHAME`: `-10` (`medium`)
  - `VOID_STATE_ON_SUBMIT`: `-10` (`low`)
- **Verdict Tiers:**
  - `score >= 80` -> `"NICE"` (*"Surprisingly humane. Santa approves."*)
  - `score >= 45 && score < 80` -> `"COAL"` (*"Works for robots, punishes tired humans. Lump of coal."*)
  - `score < 45` -> `"KRAMPUS"` (*"Hostile cold logic detected. Users are already back on paper notebooks."*)

---

## 8. The 3 Chaotic Human Personas (`src/personas/`)

Every persona function has the exact signature:
```ts
export type PersonaRunner = (ctx: {
  targetUrl: string;
  screenshotPath: string;
}) => Promise<PersonaReport>;
```
Each launches headless Chromium via Playwright (`1280x800`), executes its chaos script, saves a PNG screenshot to `screenshotPath`, closes the browser cleanly in `finally`, and returns `PersonaReport`.

### Persona 1: `src/personas/gremlin.ts` — *"The `0000` Bypass Gremlin"*
1. Navigate to `targetUrl`.
2. Focus `#email` and type `"int"` (only 3 characters, without blurring).
   - Check if `#emailError` (or any visible `[role="alert"]` / `.error` element) becomes visible mid-typing.
   - If visible -> record `RED_BORDER_OF_SHAME` (`-10`).
3. Fill `#customerName` with `"Aunty Bola"`, `#email` with `"bola@example.com"`, `#phone` with `"0000"` (dummy bypass), `#amount` with `"5000"`.
   - Submit form and wait for response.
   - Run `classifyCoercion("0000", true)`. If response is `201` (accepted dummy phone with zero warning) -> record `COERCED_DUMMY_ACCEPTED` (`-15`).
4. Reload, then enter `"Aunty Bola (owes 5k)"` into `#amount` (schema rebellion) and submit.
   - If HTTP status is `500` or `#serverError` contains `"InternalServerError"` / `"SQLITE"` / `"stack"` -> record `RAW_SERVER_ERROR_LEAKED` (`-25`).
5. Save screenshot showing the red border / raw error.

### Persona 2: `src/personas/doubleclicker.ts` — *"The 3G Double-Clicker"*
1. Navigate to `targetUrl`.
2. Attach CDP session (`context.newCDPSession(page)`) and emulate slow 3G latency (`Network.emulateNetworkConditions`, `latency: 600`, `downloadThroughput: 50000`, `uploadThroughput: 20000`).
3. Query `GET /api/orders` to record `beforeCount`.
4. Fill valid fields (`"Chidi Okafor"`, `"chidi@example.com"`, `"08031234567"`, `"15000"`).
5. Rapidly click `#submitBtn` **3 times** with 150ms spacing.
   - Check after click 1 whether `#submitBtn` became `disabled` or changed text to indicate saving. If NOT -> record `VOID_STATE_ON_SUBMIT` (`-10`).
6. Wait 3500ms for in-flight requests to settle, then query `GET /api/orders` for `afterCount`.
   - If `afterCount - beforeCount > 1` -> record `DUPLICATE_WRITE_ON_RETRY` (`-30`) with evidence `"3 clicks created ${afterCount - beforeCount} duplicate orders"`.
7. Save screenshot.

### Persona 3: `src/personas/abandoner.ts` — *"The Mid-Thought Abandoner"*
1. Navigate to `targetUrl`.
2. Type partial realistic data into `#customerName` (`"Mama Titi"`) and `#amount` (`"12500"`), do NOT submit.
3. Wait 300ms, then execute `await page.reload({ waitUntil: "networkidle" })`.
4. Read values of `#customerName` and `#amount`.
   - If both are empty (`""`) -> record `DRAFT_WIPED_ON_RELOAD` (`-20`) with evidence `"Page reload wiped unsaved customerName and amount"`.
5. Save screenshot.

---

## 9. Sprite Checkpoint & Restore Wrapper (`src/sprite/checkpoint.ts`)

Must expose:
```ts
export interface CheckpointManager {
  createBaseline(comment: string): Promise<string>;
  restore(checkpointId: string): Promise<void>;
}
```
- **When `mode === "sprite"`:**
  - `createBaseline(comment)` runs `sprite checkpoint create --comment "<comment>"` via `child_process.execFile`, parses the returned checkpoint ID (e.g. `v1`), and returns it.
  - `restore(checkpointId)` runs `sprite restore <checkpointId>` via `child_process.execFile`.
- **When `mode === "local"`:**
  - `createBaseline(comment)` calls `POST ${targetUrl}/api/reset` (if available) and copies `demo-shop/orders.db` to `artifacts/baseline.db`, returning `"local-baseline-v1"`.
  - `restore(checkpointId)` restores `artifacts/baseline.db` over `demo-shop/orders.db` and calls `POST ${targetUrl}/api/reset`.

---

## 10. Zero-Token Sprites Connectors (`src/connectors/`)

### `src/connectors/gateway.ts`
- `discoverConnector(provider: "github" | "pinecone" | "discord")`:
  - Runs `sprite-env connectors find <provider>` (with 3s timeout).
  - If exit code is 0 and output contains a gateway URL, returns `{ available: true, gatewayUrl }`.
  - Otherwise returns `{ available: false, reason }` (so local/unconfigured runs degrade cleanly to `"mocked"`/`"skipped"` and write the exact payload to `artifacts/<runId>/<provider>-payload.json`).

### `src/connectors/github.ts`
- Uses `discoverConnector("github")`.
- If `repo` and `prNumber` are set and connector is available, POSTs the formatted Markdown Naughty/Nice audit comment to `${gatewayUrl}/repos/${repo}/issues/${prNumber}/comments` (zero Authorization header—injected by Fly.io gateway!).

### `src/connectors/pinecone.ts`
- Uses `discoverConnector("pinecone")`.
- Computes a lightweight deterministic 16-dim feature vector from `finding.code` + `finding.persona` (no external embedding API key needed!).
- Queries Pinecone for matching past `findingCode` entries in this repo to populate `repeatSins`, then upserts the new run's findings with metadata `{ repo, findingCode, persona, timestamp }`.

### `src/connectors/discord.ts`
- Uses `discoverConnector("discord")`.
- Posts a concise festive embed with Scrooge Score, Verdict Tier (`NICE` / `COAL` / `KRAMPUS`), and top 3 findings.

---

## 11. The "Ugliest Sweater" Dashboard (`src/web/`)

Runs on `http://0.0.0.0:8080` (exposed on Fly.io Sprite via `sprite-env service register http --port 8080 --protocol http -- node dist/src/cli.js serve`).

### Visual Spec (`src/web/public/sweater.css` & `renderReport.ts`)
- **Intentionally Tacky Holiday Sweater Aesthetic:**
  - CSS repeating conic/linear-gradient **red (`#b91c1c`), forest green (`#14532d`), gold (`#facc15`), and snow-white (`#fefce8`) knitted fair-isle border** framing the viewport.
  - Animated blinking CSS fairy lights along the top header bar.
  - Bold retro monospace/pixel-styled header: `SCROOGE v2026 - NAUGHTY/NICE HUMAN-FAULT AUDITOR`.
- **Required Dashboard Panels:**
  1. **Security Proof Banner:** `SECRETS IN SPRITE: 0 | CONNECTORS: GATEWAY-ONLY | CHECKPOINTS RESTORED: N`
  2. **Scrooge-O-Meter:** Large score (`e.g. 0 / 100` or `20 / 100`) + giant stamped badge (`NICE`, `COAL`, or `KRAMPUS`).
  3. **"Run Scrooge Demo Now" Button:** Calls `POST /api/run-demo` on the Express server, streams/awaits the live 3-persona run against `demo-shop`, and refreshes the dashboard with live results + screenshots!
  4. **3 Persona Cards:** Each shows persona name, duration, findings list with severity pills, PLSE fix recommendations, and embedded screenshot (`/artifacts/<runId>/<persona>.png`).
  5. **Pinecone Repeat-Sin Tracker:** Displays any recurring findings recalled from Pinecone.

---

## 12. Exact CLI Interface (`src/cli.ts`)

Support these exact 3 commands via `npx tsx src/cli.ts <cmd>` (and `npm run ...` scripts):
1. `scrooge demo [--mode=local|sprite]`
   - Boots `demo-shop` on `:4173`, runs the full 3-persona orchestrator with baseline checkpoint + restores, prints a crisp ASCII Scrooge verdict table to stdout, writes `artifacts/latest/verdict.json` and `artifacts/latest/report.html`, shuts down `demo-shop`, and exits `0`.
2. `scrooge audit --url <targetUrl> [--repo <owner/repo>] [--pr <number>] [--mode=local|sprite]`
   - Runs the 3-persona orchestrator against any live URL, posts to GitHub/Pinecone/Discord via Sprites connectors when attached, and saves artifacts.
3. `scrooge serve [--port 8080] [--mode=local|sprite]`
   - Starts the Ugly Sweater web dashboard on `--port` (default `8080`) with `GET /`, `GET /api/latest`, `POST /api/run-demo`, and static `/artifacts`.

---

## 13. Verification & Acceptance Criteria

The implementation is ONLY complete when ALL of the following pass with exit code `0`:

1. **Unit Tests (`tests/entropy.test.ts`):**
   - `classifyCoercion("0000", true).coerced === true`
   - `classifyCoercion("1234", false).coerced === true`
   - `classifyCoercion("asdf", false).coerced === true`
   - `classifyCoercion("5000", false).coerced === false` (false-positive guard)
   - `classifyCoercion("Ada", false).coerced === false` (false-positive guard)
   - `classifyCoercion("John", false).coerced === false` (false-positive guard)
2. **Scorer Tests (`tests/scorer.test.ts`):**
   - 0 findings -> `score: 100, tier: "NICE"`
   - `-30` finding -> `score: 70, tier: "COAL"`
   - All 6 findings (`-110` raw) -> clamped to `score: 0, tier: "KRAMPUS"`
3. **End-to-End Test (`tests/e2e-demo.test.ts`):**
   - Runs `runScrooge({ targetUrl: "http://127.0.0.1:4173", mode: "local", startDemoShop: true, artifactsDir: "./artifacts/test-run" })`.
   - Asserts `verdict.restoresExecuted === 3`.
   - Asserts `verdict.tier === "KRAMPUS"`.
   - Asserts findings include `RED_BORDER_OF_SHAME`, `COERCED_DUMMY_ACCEPTED`, `RAW_SERVER_ERROR_LEAKED`, `DUPLICATE_WRITE_ON_RETRY`, `VOID_STATE_ON_SUBMIT`, and `DRAFT_WIPED_ON_RELOAD`.
   - Asserts all 3 persona screenshots exist on disk and are > 1 KB.
4. **Typecheck & Build:**
   - `npm run typecheck` (`tsc --noEmit`) exits `0`.
   - `npm test` (`vitest run`) exits `0`.

---

## 14. Step-by-Step Execution Order (For the Executor)

Execute strictly in this order without skipping steps:

1. **Phase 1 — Scaffold:** Create `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, and run `npm install` + `npx playwright install chromium`.
2. **Phase 2 — Core Types & Analysis:** Implement `src/types.ts`, `src/analysis/entropy.ts`, `src/analysis/scorer.ts`, and verify `tests/entropy.test.ts` + `tests/scorer.test.ts` pass.
3. **Phase 3 — Demo Target App:** Implement `demo-shop/server.ts` and `demo-shop/public/index.html` with all deliberate Cold Logic traps.
4. **Phase 4 — Personas & Checkpoint Wrapper:** Implement `src/sprite/checkpoint.ts`, `src/personas/gremlin.ts`, `src/personas/doubleclicker.ts`, `src/personas/abandoner.ts`, and `src/personas/index.ts`.
5. **Phase 5 — Connectors & Orchestrator:** Implement `src/connectors/gateway.ts`, `github.ts`, `pinecone.ts`, `discord.ts`, and `src/runner/orchestrator.ts`.
6. **Phase 6 — Ugly Sweater UI, CLI & E2E Proof:** Implement `src/web/renderReport.ts`, `src/web/server.ts`, `src/web/public/index.html`, `src/web/public/sweater.css`, `src/cli.ts`, `README.md`, and run `npm run typecheck`, `npm test`, and `npm run demo`.

---

## 15. Hack-mas Deployment & Submission Checklist (Dec 26 – Jan 1)

1. On Dec 26, create Sprite:
   ```bash
   sprite create scrooge
   sprite console -s scrooge
   ```
2. Attach Sprites connectors from Fly.io dashboard (zero keys in VM): **GitHub**, **Pinecone**, **Discord**.
3. Clone repo inside Sprite, install Chromium (`npx playwright install --with-deps chromium`), and register dashboard service:
   ```bash
   sprite-env service register http --port 8080 --protocol http -- npx tsx src/cli.js serve --mode=sprite
   ```
4. Record a **60-second screen capture** showing:
   - `SECRETS IN SPRITE: 0` banner on the Ugly Sweater UI
   - Clicking **Run Scrooge Demo Now**
   - Checkpoint -> 3 personas attacking `demo-shop` -> restores -> `0/100 KRAMPUS` verdict + screenshots
   - Live GitHub PR comment posted via zero-token connector.
5. Post demo on X / LinkedIn tagging `@flydotio` and submit repo + demo link on `https://fly.io/hackmas` before **Friday, Jan 1, 2027, 23:59 PST**.
