# Scrooge Human-Fault Tolerance Benchmarks

Measured inside a real **Fly.io Sprite** (`scrooge-6z45.sprites.app`, `linux x64`, Node `v26.10.0`) at `2026-12-26T06:23:58.509Z` with **N=3** full Playwright runs per target. Zero secrets stored in the Sprite.

## Summary: True Positives vs. False Positives

| Target App | Expected Tier | Observed Scores | Observed Findings | Total Run (min / median / max ms) |
| --- | --- | --- | --- | --- |
| **ColdLogic Shop** (6 deliberate traps) | `KRAMPUS` (0/100) | `0, 0, 0` | `6, 6, 6` / 6 | `24105 / 25431 / 28860` |
| **HumaneLogic Shop** (0 traps control) | `NICE` (100/100) | `100, 100, 100` | `0, 0, 0` / 0 | `22497 / 22523 / 23722` |

- **Detection rate (ColdLogic):** **100%** (6/6 traps on every run)
- **False positives (HumaneLogic):** **0** across 3 runs

## Per-Persona Latency (median ms, inside Sprite)

| Persona | ColdLogic Shop (ms) | HumaneLogic Shop (ms) |
| --- | --- | --- |
| `gremlin` | 3377 | 3300 |
| `doubleclicker` | 6161 | 6079 |
| `abandoner` | 1102 | 1064 |

## Zero-Token Connector Status (Live Inside Sprite)

Verified in live run **`run-20261226-065152-mo6i`** posted to [PR #1](https://github.com/intisor/scrooge/pull/1) (`0` secrets in Sprite):

```json
{
  "github": "sent",
  "pinecone": "sent",
  "box": "sent",
  "deepgram": "sent",
  "gemini": "sent",
  "discord": "mocked"
}
```

## AI Intelligence Layer Proof (`gemini-3.5-flash-lite` + `aura-2-thalia-en`)

- **Model:** `gemini-3.5-flash-lite` via Google AI Studio permanent free tier (native Fly.io `gemini` connector, zero API key in VM)
- **Privacy Guardrail:** `sanitizeForFreeTier()` redacts emails and 10-15 digit phone numbers before every prompt (`tests/llm.test.ts`: 2/2 passed)
- **Score Integrity:** LLM output never overrides deterministic scores or penalties (`ColdLogic` stays `0/100 KRAMPUS`, `HumaneLogic` stays `100/100 NICE`)
- **Live Repeat-Sin Recall:** Pinecone recalled `RED_BORDER_OF_SHAME` (`seen 3x before`) and the other 5 findings (`seen 2x before`)
- **Live `aiCritique` captured (`run-20261226-065152-mo6i`):**
  > Implement database unique constraints or idempotency keys on the order creation endpoint to prevent duplicate writes during network retries. Additionally, wrap the backend controller in a try catch block to sanitize unexpected SQL mismatch errors before they reach the client.
- **Voice Roast Output:** Synthesized custom script via Deepgram `aura-2-thalia-en` (`verdict.wav`, `~1.05 MB` WAV) and archived to Box `/Scrooge Audits/run-20261226-065152-mo6i/`

## Live Semantic DOM Discovery Probe (Read-Only, Zero Hardcoded IDs)

Run inside the `scrooge` Sprite via `src/personas/discoverForm.ts` (`tests/discoverForm.test.ts`: 2/2 passed):

| Live URL | Discovered Fields |
| --- | --- |
| `https://zikfash.com/` | `customerName: "#shopNameInput"`, `phone: "#phoneInput"`, `submit: "button:nth-of-type(5)"` |
| `https://iweoja.intitech.dev/` | `submit: "#heroSaveBtn"` |
| `https://intitech.dev/` | `{}` (no form on page, zero crash) |

Reproduce locally or inside a Fly.io Sprite with:

```bash
BENCH_RUNS=3 npm run bench
```
