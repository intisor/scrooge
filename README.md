# Scrooge - The Adversarial Human-Fault Tolerance PR Agent

> Fly.io **Hack-mas 2026** submission. Build an agent that runs on a Sprite, uses at least one Sprites connector, and releases it before Jan 1, 2027.

Scrooge boots a target web app inside a Fly.io Sprite, takes a baseline checkpoint, unleashes **3 chaotic human personas** (Playwright + CDP network throttling), **restores the checkpoint between every persona** so each test starts from a pristine database, and posts a brutally honest **Naughty / Nice Audit** to GitHub, Pinecone, and Discord. No API key or OAuth token ever lives inside the Sprite.

The dashboard is a gloriously tacky 90s knitted-holiday-sweater control panel with blinking fairy lights and a giant `NICE` / `COAL` / `KRAMPUS` stamp.

## Why Sprites

Traditional CI verifies that software works for rational robots. Scrooge tests whether software tolerates tired, impatient, confused humans:

- **Hardware-isolated Linux microVM:** the target app and Playwright run in a real Linux environment with a real database file.
- **Whole-VM checkpoint and restore:** `sprite checkpoint create` and `sprite restore` rewind the filesystem and SQLite database between personas in about a second. The dashboard stays in its own Sprite, and Scrooge restores only a separate target Sprite (`-s <target-sprite>`), so the dashboard process is never killed.
- **Zero-token Sprites connectors:** GitHub, Pinecone, and Discord calls go through the Sprites gateway. The Sprite only knows the gateway URL.

## What Scrooge catches

| Finding code | Persona | Penalty | Meaning |
| --- | --- | --- | --- |
| `RED_BORDER_OF_SHAME` | Gremlin | -10 | Error shown mid-typing after 1 to 3 characters |
| `COERCED_DUMMY_ACCEPTED` | Gremlin | -15 | App accepted `0000` / `asdf` for a required field |
| `RAW_SERVER_ERROR_LEAKED` | Gremlin | -25 | 500 or raw stack/JSON error shown to the user |
| `VOID_STATE_ON_SUBMIT` | Double-Clicker | -10 | No disabled or loading state during a slow submit |
| `DUPLICATE_WRITE_ON_RETRY` | Double-Clicker | -30 | Triple click on 3G created duplicate database rows |
| `DRAFT_WIPED_ON_RELOAD` | Abandoner | -20 | Reload silently wiped unsaved input |

Score starts at 100 and is clamped to 0 to 100. `>= 80` = NICE, `45..79` = COAL, `< 45` = KRAMPUS. All 6 traps in the demo shop total -110, so the built-in demo verdict is **0 / 100 KRAMPUS**.

## Quick start (local, offline, deterministic)

Requirements: Node.js 22.5+ (the demo shop uses the built-in `node:sqlite`), npm, and Playwright Chromium.

```bash
npm install
npx playwright install chromium
npm run typecheck
npm test
npm run demo
npm run serve
# open http://127.0.0.1:8080 and click "Run Scrooge Demo Now"
```

`--mode=local` uses a local SQLite file copy/restore and JSON payload files instead of Sprite checkpoints and connectors. It runs the full three-persona attack offline.

## CLI

```bash
# Boot demo-shop on :4173, run all 3 personas with restores, print verdict, write artifacts
npx tsx src/cli.ts demo [--mode=local|sprite] [--target-sprite <name>]

# Audit any live URL, optionally post a PR comment
npx tsx src/cli.ts audit --url http://127.0.0.1:4173 --repo owner/repo --pr 12 [--mode=local|sprite] [--target-sprite <name>]

# Start the Ugly Sweater dashboard
npx tsx src/cli.ts serve [--port 8080] [--mode=local|sprite] [--target-sprite <name>]
```

`--target-sprite` names the separate Sprite that hosts the target app. In sprite mode, Scrooge runs `sprite checkpoint create -s <target>` and `sprite restore -s <target>` against that Sprite only. It never runs `sprite restore` on the current (dashboard) Sprite. Without `--target-sprite` (or `SCROOGE_TARGET_SPRITE`), sprite mode uses the safe app-level reset instead: snapshot the SQLite file and `POST /api/reset`.

Dashboard API:

- `GET /` - Ugly Sweater Control Panel
- `GET /api/latest` - latest verdict JSON (or `{ "empty": true }`)
- `POST /api/run-demo` - runs the full 3-persona demo and returns the verdict
- `GET /artifacts/*` - verdicts, reports, payloads, and persona screenshots

## Artifacts

Each run writes to `artifacts/<runId>/`:

```text
artifacts/
  baseline.db                 # local mode baseline snapshot
  pinecone-memory.json        # local repeat-sin memory
  latest/
    verdict.json
    report.html               # standalone Ugly Sweater scorecard
    report.md
    github.json               # saved payload when connector is not attached
    discord.json
    pinecone.json
  <runId>/
    verdict.json
    report.html
    report.md
    gremlin.png               # persona evidence screenshots
    doubleclicker.png
    abandoner.png
    github-payload.json
    pinecone-payload.json
    discord-payload.json
```

Run the demo twice and the second run recalls repeat sins from Pinecone (or the local memory file), for example `DUPLICATE_WRITE_ON_RETRY: seen 1x before`.

## Deploy on a Fly.io Sprite (Hack-mas)

```bash
sprite create scrooge
sprite console -s scrooge

# Inside the Sprite
git clone <your-repo-url> scrooge && cd scrooge
npm install
npx playwright install --with-deps chromium

# Attach GitHub, Pinecone, and Discord connectors from the Fly.io dashboard
# (zero keys are copied into the Sprite)

sprite-env service register http --port 8080 --protocol http -- npx tsx src/cli.ts serve --mode=sprite
```

Safer restore flow (two Sprites, the dashboard never restarts):

```bash
# 1. Create a separate target Sprite that hosts the app under test
sprite create scrooge-target

# 2. On scrooge-target: clone the repo, install, and register demo-shop on 4173
#    sprite-env service register http --port 4173 --protocol http -- npx tsx demo-shop/server.ts

# 3. From a machine or Sprite with sprite CLI org access, audit the target URL.
#    Only scrooge-target is checkpointed and restored.
npx tsx src/cli.ts audit --url <scrooge-target-url> \
  --repo owner/repo --pr 12 --mode=sprite --target-sprite scrooge-target
```

Full steps and safety rules are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

Verify zero secrets and connector discovery inside the Sprite:

```bash
env | grep -E 'GITHUB_TOKEN|PINECONE_API_KEY|DISCORD_WEBHOOK' || echo "no secrets in Sprite"
sprite-env connectors find github
sprite-env connectors find pinecone
sprite-env connectors find discord
```

Full deployment, connector, and submission details are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Repository layout

```text
scrooge/
  PRD.md
  README.md
  package.json / tsconfig.json / vitest.config.ts
  demo-shop/                  # ColdLogic Shop target with deliberate traps
  src/
    types.ts                  # shared contracts
    cli.ts                    # demo | audit | serve
    analysis/                 # entropy + scoring rubric
    sprite/checkpoint.ts      # Sprite checkpoint/restore + local fallback
    personas/                 # gremlin, doubleclicker, abandoner
    connectors/               # gateway, github, pinecone, discord
    runner/orchestrator.ts    # boot -> checkpoint -> personas -> restore -> verdict
    util/process.ts           # CLI runner (supports Node-script stubs for tests)
    web/                      # dashboard server, report renderer, sweater UI
  tests/                      # entropy, scorer, e2e demo
  docs/                       # architecture and engineering documentation
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Engineering handbook](docs/ENGINEERING.md)
- [Security and zero-token model](docs/SECURITY.md)
- [Testing strategy](docs/TESTING.md)
- [Deployment and Hack-mas submission](docs/DEPLOYMENT.md)
- [Demo video script and public posts](docs/VIDEO_SCRIPT.md)

## Hack-mas rules mapped to Scrooge

| Rule | How Scrooge satisfies it |
| --- | --- |
| Runs on a Sprite | Orchestrator, dashboard, Playwright, and demo-shop run on the Sprite; checkpoints use `sprite checkpoint create` / `sprite restore` |
| Uses at least one Sprites connector | GitHub (PR comment), Pinecone (repeat-sin memory), Discord (verdict alert), all via `sprite-env connectors find` gateway URLs |
| Ugliest Sweater Award | Full knitted fair-isle border, blinking fairy lights, giant stamped verdict |
| Pinecone partner prize | Deterministic 16-dim feature vectors, repeat-sin recall, upsert with `{ repo, findingCode, persona, timestamp }` |

## License

MIT. Built for Fly.io Hack-mas 2026.
