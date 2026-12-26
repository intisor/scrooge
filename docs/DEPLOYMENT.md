# Deployment and Hack-mas Submission

## 1. Local development

```bash
npm install
npx playwright install chromium
npm run typecheck
npm test
npm run demo
npm run serve
```

Open `http://127.0.0.1:8080` for the Ugly Sweater dashboard.

Local stub tests run with `npm test` and need no Sprite:

- `tests/checkpoint.test.ts` injects a fake `sprite` executable with `SPRITE_BIN`. It checks that cross-Sprite restore uses `-s scrooge-target` and that self-restore is never called.
- `tests/gateway-stub.test.ts` injects a fake `sprite-env` with `SPRITE_ENV_BIN` that prints a local gateway URL. A local HTTP server records GitHub, Pinecone, and Discord gateway calls, checks that no `Authorization` header is sent, and checks fallback payloads.

To point Scrooge at your own stub, set `SPRITE_ENV_BIN` to a Node script that prints a gateway URL on stdout for `connectors find <provider>`, and set `SPRITE_BIN` to a Node script that records or simulates `checkpoint create` and `restore`.

Windows note: the project runs in Git Bash. `npm run demo` binds loopback `127.0.0.1:4173` for demo-shop, and the dashboard binds `0.0.0.0:8080`.

## 2. Environment variables

| Variable | Default | Secret? | Purpose |
| --- | --- | --- | --- |
| `DEMO_PORT` | `4173` | No | Standalone demo-shop port |
| `DEMO_DB_PATH` | `demo-shop/orders.db` | No | Override SQLite location for demo-shop |
| `DISCORD_CHANNEL_ID` | `scrooge-audits` | No | Discord channel routed by the connector |
| `SCROOGE_TARGET_SPRITE` | none | No | Separate Sprite that hosts the target app (same as `--target-sprite`) |
| `SCROOGE_SPRITE_NAME` | `SPRITE_NAME` | No | Current Sprite name; blocks a restore that targets the dashboard Sprite |
| `SPRITE_BIN` | `sprite` | No | Override for the `sprite` executable (tests and local stubs) |
| `SPRITE_ENV_BIN` | `sprite-env` | No | Override for the `sprite-env` executable (tests and gateway stubs) |

No provider tokens are accepted or needed inside the Sprite. GitHub, Pinecone, and Discord credentials live in Fly.io connectors. The `SPRITE_BIN` and `SPRITE_ENV_BIN` overrides are executable paths, not credentials.

## 3. Fly.io Sprite deployment

### 3.1 Create and enter the Sprite

```bash
sprite create scrooge
sprite console -s scrooge
```

### 3.2 Install the app inside the Sprite

```bash
git clone <your-repo-url> scrooge
cd scrooge
npm install
npx playwright install --with-deps chromium
npm run typecheck
npm test
```

### 3.3 Attach connectors (zero keys in the VM)

From the Fly.io dashboard for the organization, create and attach connectors to the `scrooge` Sprite:

- **GitHub**: OAuth grant with permission to comment on pull requests.
- **Pinecone**: API key stored in the connector; pipeline hosting gateway access.
- **Discord**: bot/app credentials stored in the connector; allow the messages endpoint for the target channel.

Scope each connector to the Sprites that need it. Connectors are deny-by-default.

Verify inside the Sprite:

```bash
sprite-env connectors find github
sprite-env connectors find pinecone
sprite-env connectors find discord
```

Each command should print a gateway URL such as `https://.../v1/gateway/<provider>/<connection_id>`. Scrooge parses the first URL from the output.

### 3.4 Register the dashboard service

```bash
sprite-env service register http --port 8080 --protocol http -- npx tsx src/cli.ts serve --mode=sprite
```

The dashboard then answers on the Sprite service URL. The banner must show `SECRETS IN SPRITE: 0 | CONNECTORS: GATEWAY-ONLY | CHECKPOINTS RESTORED: N`.

The dashboard's **Run Scrooge Demo Now** button starts the built-in demo-shop inside this Sprite. In sprite mode, without a target Sprite, restore uses the safe app-level reset (SQLite snapshot plus `POST /api/reset`) and never calls `sprite restore` on this Sprite. The dashboard stays alive.

### 3.5 Safer restore flow: keep the dashboard and target in separate Sprites

`sprite restore` restarts the environment and ends active sessions. If the audit runs inside the Sprite it restores, the dashboard process dies. Scrooge prevents this by restoring only a separate target Sprite.

Topology:

```text
Sprite "scrooge" (dashboard, always alive)
  - Ugly Sweater dashboard :8080
  - orchestrator + Playwright
  - runs: sprite checkpoint create -s scrooge-target ...
  - runs: sprite restore -s scrooge-target <id>
            |
            v  (only this Sprite restarts)
Sprite "scrooge-target" (app under test)
  - demo-shop on :4173 with its SQLite database
```

Setup:

```bash
# 1. Create the target Sprite
sprite create scrooge-target
sprite console -s scrooge-target

# 2. On scrooge-target: clone the repo, install, register the demo-shop service
git clone <your-repo-url> scrooge && cd scrooge
npm install
sprite-env service register http --port 4173 --protocol http -- npx tsx demo-shop/server.ts
# note the public URL of the target service
```

Run the audit from a machine or runner Sprite that has `sprite` CLI access to the organization:

```bash
npx tsx src/cli.ts audit \
  --url <scrooge-target-url> \
  --repo owner/repo \
  --pr 12 \
  --mode=sprite \
  --target-sprite scrooge-target
```

The same setting works through `SCROOGE_TARGET_SPRITE=scrooge-target` or `scrooge serve --mode=sprite --target-sprite scrooge-target`.

Safety rules built into `src/sprite/checkpoint.ts`:

1. `sprite restore -s <targetSprite> <id>` runs only when `targetSprite` is set and differs from the current Sprite (`SCROOGE_SPRITE_NAME` or `SPRITE_NAME`).
2. If `targetSprite` is missing, Scrooge takes a non-destructive checkpoint of the current Sprite for the record, then restore uses the SQLite snapshot copy plus `POST /api/reset`. It logs: `Destructive self-restore disabled: ...`.
3. If `targetSprite` equals the current Sprite, restore is refused and the same safe reset runs.
4. The local browser recording (`--mode=local`) never calls the `sprite` CLI at all.

Prerequisite: cross-Sprite control needs `sprite` CLI authorization for the organization on the machine or Sprite that runs the audit. If the dashboard Sprite cannot control the target Sprite, run the audit from your workstation or a dedicated runner Sprite and let the dashboard only display results.

### 3.6 Run an audit with PR delivery

```bash
npx tsx src/cli.ts audit \
  --url http://127.0.0.1:4173 \
  --repo owner/repo \
  --pr 12 \
  --mode=sprite
```

In Sprite mode:

- Baseline uses `sprite checkpoint create --comment scrooge-baseline`.
- Restore uses `sprite restore <id>` after every persona.
- GitHub posts the markdown audit to `<gateway>/repos/<repo>/issues/<pr>/comments`.
- Pinecone queries repeat sins and upserts new findings.
- Discord posts the verdict embed.

If a connector is not attached, the run still completes, status becomes `mocked`, and the exact payload is saved to `artifacts/latest/<provider>.json`.

### 3.7 Sprite mode behavior summary

With `--target-sprite scrooge-target`, every persona is followed by a real `sprite restore -s scrooge-target <id>` and a health poll. Only the target Sprite restarts, so the dashboard process and its HTTP request stay alive. Without a target Sprite, Scrooge never runs `sprite restore` on the current Sprite; it uses the app-level reset instead. This removes the earlier risk of a restore killing the dashboard process.

## 4. Submission checklist (Dec 26 to Jan 1, 23:59 PST)

Source: Fly.io Hack-mas rules (fly.io/hackmas). Requirements: build an agent that runs on a Sprite, uses at least one Sprites connector, share it, and submit the link before midnight PST on Friday, January 1.

- [ ] Sprite created and running with the latest code.
- [ ] Playwright Chromium installed inside the Sprite.
- [ ] At least one connector attached (GitHub, Pinecone, and Discord for all prizes).
- [ ] `sprite-env service register` succeeds and dashboard URL loads.
- [ ] Security banner shows zero secrets in Sprite.
- [ ] Live run completes with `KRAMPUS` and 3 screenshots.
- [ ] GitHub PR comment posted via gateway (or payload saved locally and shown).
- [ ] Pinecone repeat sin shown on a second run.
- [ ] 60-second demo video recorded and exported.
- [ ] Public post published on X and LinkedIn tagging `@flydotio`.
- [ ] Repository link and demo link submitted on `https://fly.io/hackmas`.
- [ ] README and docs updated with final links.

## 5. Recording the 60-second demo

Follow `docs/VIDEO_SCRIPT.md`. Suggested flow:

1. Open the dashboard in the Sprite service URL.
2. Point at the security banner `SECRETS IN SPRITE: 0`.
3. Click **Run Scrooge Demo Now** and let the step log play.
4. Show the verdict `0 / 100 KRAMPUS`, the 3 persona cards, and the screenshots.
5. Click again to show Pinecone repeat sins.
6. Cut to the GitHub PR comment posted by the connector.

## 6. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Executable doesn't exist` from Playwright | Chromium not installed | `npx playwright install chromium` (add `--with-deps` on Linux) |
| Port 4173 already in use | An old demo-shop is running | Stop it or set `DEMO_PORT` consistently for both target and run config |
| `EADDRINUSE` on 8080 | Another dashboard is running | `--port 8081` |
| Connectors report `mocked` | Not in a Sprite or connector not attached | Run `sprite-env connectors find <provider>` and attach in the dashboard |
| `sprite-env CLI not found` | Local machine | Expected in local mode; payloads are saved locally |
| SQLite restore warning on Windows | File lock during copy | Harmless: `POST /api/reset` still clears the table |
| Verdict shows repeat sins on first local run | Old `artifacts/pinecone-memory.json` | Delete `artifacts/pinecone-memory.json` |
| E2E test times out | Cold Chromium or port conflict | Run `npm test` alone and check port 4173 |
| Log says `Destructive self-restore disabled` | Sprite mode without a separate target Sprite | Expected safe fallback: app-level reset ran and the dashboard stayed alive. Pass `--target-sprite <name>` for whole-VM restore |
| `sprite restore` fails with an auth or permission error | The runner's `sprite` CLI lacks org access to the target Sprite | Run `scrooge audit` from a workstation or runner Sprite with CLI access; never run it inside the target Sprite |
| Gateway stub test fails on Windows | Stub script path or env not set | Ensure the stub is a `.mjs` file; `runCommand` runs Node scripts with the current Node binary |
