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

```json
{
  "github": "connected",
  "pinecone": "sent",
  "box": "sent",
  "deepgram": "sent",
  "discord": "mocked"
}
```

Reproduce locally or inside a Fly.io Sprite with:

```bash
BENCH_RUNS=3 npm run bench
```
