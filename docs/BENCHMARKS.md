# Scrooge Human-Fault Tolerance Benchmarks

Measured on `win32 x64` (Node `v24.21.0`) at `2026-12-26T06:22:47.675Z` with **N=1** full Playwright runs per target.

## Summary: True Positives vs. False Positives

| Target App | Expected Tier | Observed Scores | Observed Findings | Total Run (min / median / max ms) |
| --- | --- | --- | --- | --- |
| **ColdLogic Shop** (6 deliberate traps) | `KRAMPUS` (0/100) | `0` | `6` / 6 | `13308 / 13308 / 13308` |
| **HumaneLogic Shop** (0 traps control) | `NICE` (100/100) | `100` | `0` / 0 | `12792 / 12792 / 12792` |

- **Detection rate (ColdLogic):** 100% (6/6 traps on every run)
- **False positives (HumaneLogic):** 0 across 1 runs

## Per-Persona Latency (median ms)

| Persona | ColdLogic Shop (ms) | HumaneLogic Shop (ms) |
| --- | --- | --- |
| `gremlin` | 4324 | 4156 |
| `doubleclicker` | 6896 | 6733 |
| `abandoner` | 1816 | 1747 |

## Zero-Token Connector Status (Last Run)

```json
{
  "github": "skipped",
  "pinecone": "mocked",
  "box": "mocked",
  "deepgram": "mocked",
  "discord": "mocked"
}
```

Reproduce locally or inside a Fly.io Sprite with:

```bash
BENCH_RUNS=1 npm run bench
```
