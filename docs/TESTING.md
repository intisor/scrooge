# Testing Strategy

## 1. Test pyramid

| Level | Scope | File | Runtime |
| --- | --- | --- | --- |
| Unit | Entropy, sequential detection, coercion guards | `tests/entropy.test.ts` | milliseconds |
| Unit | Rubric, dedupe, clamping, tier boundaries | `tests/scorer.test.ts` | milliseconds |
| End-to-end | Full orchestrator against the built-in demo shop | `tests/e2e-demo.test.ts` | ~15 to 25 seconds |
| Stub suite | Safe Sprite restore plan with a fake `sprite` CLI | `tests/checkpoint.test.ts` | ~1 second |
| Stub suite | Connector gateway paths with a fake `sprite-env` and local HTTP gateway | `tests/gateway-stub.test.ts` | ~18 seconds (includes one full orchestrator run) |
| Manual browser | Dashboard load, button run, screenshots, repeat sins | Browser panel via `npm run serve` | ~20 seconds |

Static verification: `npm run typecheck` (`tsc --noEmit`).

## 2. Commands

```bash
npm run typecheck        # strict type check
npm test                 # vitest run (all tests, serial)
npx vitest run tests/entropy.test.ts tests/scorer.test.ts   # unit only
npx vitest run tests/e2e-demo.test.ts                       # e2e only
npx vitest run tests/checkpoint.test.ts tests/gateway-stub.test.ts   # local stubs
npm run demo             # CLI smoke run with ASCII verdict
```

## 3. Unit test matrix

### Entropy and coercion

| Input | Prior validation error | Expected `coerced` |
| --- | --- | --- |
| `0000` | true | true (repeated char, entropy 0) |
| `aaaa` | false | true (repeated char) |
| `...` | false | true (repeated char) |
| `1234` | false | true (ascending digits) |
| `4321` | false | true (descending digits) |
| `asdf` | false | true (QWERTY walk) |
| `qwer` | false | true (QWERTY walk) |
| `zxcv` | false | true (QWERTY walk) |
| `55555` | true | true (low entropy after validation error) |
| `5000` | false | false (false-positive guard) |
| `10000` | false | false (false-positive guard) |
| `Ada` | false | false (false-positive guard) |
| `John` | false | false (false-positive guard) |
| empty | any | false, entropy 0 |

### Scorer

| Findings | Expected score | Expected tier |
| --- | --- | --- |
| none | 100 | NICE |
| `DUPLICATE_WRITE_ON_RETRY` (-30) | 70 | COAL |
| all 6 codes (-110 raw) | 0 (clamped) | KRAMPUS |
| duplicate code twice | one deduction, 90 | NICE |
| -30, -25, -20, -15 (raw -90) | 10 | KRAMPUS |

Boundaries: 100 and 80 are NICE; 79 and 45 are COAL; 44 and 0 are KRAMPUS.

## 4. End-to-end test

`tests/e2e-demo.test.ts` calls:

```ts
runScrooge({
  targetUrl: "http://127.0.0.1:4173",
  mode: "local",
  startDemoShop: true,
  artifactsDir: "./artifacts/test-run"
})
```

What happens during the test:

1. Demo shop starts in-process on 127.0.0.1:4173 with a fresh `demo-shop/orders.db` table.
2. Local baseline: `POST /api/reset` then copy `orders.db` to `artifacts/baseline.db`.
3. Gremlin: catches `RED_BORDER_OF_SHAME`, `COERCED_DUMMY_ACCEPTED`, `RAW_SERVER_ERROR_LEAKED`; writes `gremlin.png`.
4. Restore 1: database back to zero orders.
5. Double-Clicker: throttles via CDP, catches `VOID_STATE_ON_SUBMIT` and `DUPLICATE_WRITE_ON_RETRY` (3 clicks create 3 rows); writes `doubleclicker.png`.
6. Restore 2: clears duplicate rows.
7. Abandoner: catches `DRAFT_WIPED_ON_RELOAD`; writes `abandoner.png`.
8. Restore 3: clean final state. `restoresExecuted === 3`.
9. Scorer: 6 unique findings, raw penalty 110, score 0, tier KRAMPUS.
10. Connectors: `sprite-env` is absent, so Pinecone/GitHub/Discord degrade to payload files; repeat sins come from local memory if this is a repeat run.
11. Verdict and reports written to run directory and `latest/`.

Assertions:

- `restoresExecuted === 3`
- `tier === "KRAMPUS"` and `score === 0`
- findings contain all 6 codes
- 3 personas, each with a screenshot on disk larger than 1 KB
- `latest/verdict.json` exists

### 4.1 Checkpoint isolation tests (`tests/checkpoint.test.ts`)

The test injects a fake `sprite` executable through `SPRITE_BIN`. The stub records every call to a log and returns `Checkpoint created: v7`. A tiny HTTP server serves `/health` and counts `/api/reset` calls.

| Case | Expected behavior |
| --- | --- |
| `targetSprite: "scrooge-target"`, current Sprite `scrooge` | `checkpoint create -s scrooge-target --comment ...` and `restore -s scrooge-target v7`; no restore call without `-s` |
| No `targetSprite` | Checkpoint is created on the current Sprite (record only); restore makes zero `sprite restore` calls, copies `baseline.db` back, and calls `POST /api/reset` |
| `targetSprite` equals current Sprite | Restore is refused; zero `sprite restore` calls; app-level reset restores the SQLite file |
| Local mode | Zero `sprite` calls; snapshot copy and reset only |

### 4.2 Connector gateway stub tests (`tests/gateway-stub.test.ts`)

The test injects a fake `sprite-env` through `SPRITE_ENV_BIN`. It prints `http://127.0.0.1:<port>/v1/gateway/<provider>/conn_test`. A local HTTP server records method, URL, headers, and JSON body for every request and returns provider-shaped responses.

| Case | Expected behavior |
| --- | --- |
| Discovery | `discoverConnector("github")` returns the stub gateway URL |
| Missing connector | `available: false` with `setupLink` parsed from stub output |
| GitHub sent | `POST /v1/gateway/github/conn_test/repos/acme/shop/issues/12/comments` with `{ body: markdown }`; no `Authorization`, `x-api-key`, or `x-pinecone-api-key` header; no fallback file |
| GitHub skipped | No repo or PR number means status `skipped` and zero requests |
| Pinecone sent | One `query` per unique finding code with a 16-dim vector, `topK: 50`, and repo filter; matches produce `repeatSins` with `previousCount: 2`; one `vectors/upsert` with 16-dim vectors and metadata `{ repo, findingCode, persona, timestamp }` |
| Pinecone upsert failure | Gateway returns HTTP 500: status `mocked`, repeat sins from the successful query are kept, payload saved to run directory and `latest/` |
| Discord sent | `POST .../channels/scrooge-audits/messages` with embed title `Scrooge Audit: KRAMPUS (0/100)`, 5 fields (Target, top 3 findings, Run) |
| Discord missing | Status `mocked`, zero requests, payload saved to run directory and `latest/` |
| Full orchestrator with stubs | `connectorsUsed` is `sent` for all three; 6 queries, 1 upsert with 6 vectors, 1 GitHub comment containing KRAMPUS, 1 Discord message, no local fallback files, no auth headers |

## 5. Flakiness controls

- Fixed viewport 1280x800 and headless Chromium.
- Explicit `waitForResponse` on the form POST instead of fixed sleeps for network completion.
- 5.5 second settle window after throttled clicks to absorb 600 ms latency + 1200 ms server sleep.
- Serial Vitest execution because port 4173 and the SQLite file are shared.
- E2E test timeout 180 seconds for cold Chromium start.
- Local restore falls back to `POST /api/reset` if the SQLite file copy is locked.

## 6. Manual browser acceptance test

1. Run `npm run serve`.
2. Open `http://127.0.0.1:8080` in the built-in browser.
3. Confirm the tacky sweater frame, blinking fairy lights, and title `SCROOGE v2026 - NAUGHTY/NICE HUMAN-FAULT AUDITOR`.
4. Confirm the banner reads `SECRETS IN SPRITE: 0 | CONNECTORS: GATEWAY-ONLY | CHECKPOINTS RESTORED: N`.
5. Click **Run Scrooge Demo Now**.
6. Wait roughly 15 to 25 seconds. Confirm:
   - score `0 / 100`, stamp `KRAMPUS`
   - 3 persona cards with findings, severity pills, PLSE fixes, and screenshots
   - connector statuses shown (`github=skipped`, `pinecone=mocked`, `discord=mocked` in local mode)
7. Click the button again. Confirm the Pinecone Repeat-Sin Tracker now lists the 6 finding codes as previously seen.
8. Check browser console for errors.

## 7. PRD acceptance mapping

| PRD criterion | Covered by |
| --- | --- |
| Entropy/coercion exact cases | `tests/entropy.test.ts` |
| Scorer 100 NICE, 70 COAL, 0 KRAMPUS | `tests/scorer.test.ts` |
| E2E: 3 restores, KRAMPUS, all 6 findings, 3 screenshots > 1 KB | `tests/e2e-demo.test.ts` |
| Typecheck exits 0 | `npm run typecheck` |
| `npm test` exits 0 | Vitest |
| `scrooge demo` exits 0 with ASCII table and artifacts | `npm run demo` |
| Dashboard button runs live demo and refreshes | Browser test above |

## 8. Observed verification results (December 26, 2026)

| Check | Result |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm test` | 5 files, 35 tests passed in ~44 s: entropy 15, scorer 6, e2e 1, checkpoint stub 4, gateway stub 9 (including one full orchestrator run with all three connectors `sent`) |
| `npm run demo` | exit 0, score 0/100 KRAMPUS, 3 restores, 6 findings, artifacts written |
| Built-in browser run | Dashboard loaded, **Run Scrooge Demo Now** completed a live run (run-20261226-045230-qj16), banner showed 3 restores, 3 screenshots loaded at 1280 px, repeat-sin tracker recalled 6 findings as "seen 1x before", zero console errors |
| Third browser run | Repeat-sin tracker recalled 6 findings as "seen 2x before" |
| Local connector fallback | `github=skipped`, `pinecone=mocked`, `discord=mocked`; payloads saved under `artifacts/latest/` |

The safe restore plan and connector gateway HTTP paths are now covered with local stubs (fake `sprite`, fake `sprite-env`, local HTTP gateway). A real Fly.io Sprite, real `sprite restore -s <target>` against a second Sprite, and real GitHub/Pinecone/Discord endpoints were not exercised because this machine has no `sprite` CLI, no Fly.io organization, and no attached connectors. Run the Sprite deployment checklist in `docs/DEPLOYMENT.md` before submission.

## 9. Test data and cleanup

- `demo-shop/orders.db` is gitignored and recreated automatically.
- `artifacts/` is gitignored. Test output lives under `artifacts/test-run/`.
- `artifacts/pinecone-memory.json` persists across local runs by design so repeat sins can be demonstrated. Delete it to reset local memory.
