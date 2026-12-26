# 👹 Scrooge Naughty / Nice Audit: KRAMPUS (0/100)

> Hostile cold logic detected. Users are already back on paper notebooks.

- **Target:** http://127.0.0.1:4173
- **Run:** `run-20261226-045230-qj16`
- **Timestamp:** 2026-12-26T04:52:30.248Z
- **Mode:** local
- **Baseline checkpoint:** `local-baseline-v1` (restores executed: 3)
- **Secrets held in Sprite:** 0 (gateway-only connectors)

## Persona Results

| Persona | Duration | Result | Findings |
| --- | --- | --- | --- |
| The 0000 Bypass Gremlin | 4.4s | CAUGHT | `RED_BORDER_OF_SHAME`, `COERCED_DUMMY_ACCEPTED`, `RAW_SERVER_ERROR_LEAKED` |
| The 3G Double-Clicker | 6.9s | CAUGHT | `VOID_STATE_ON_SUBMIT`, `DUPLICATE_WRITE_ON_RETRY` |
| The Mid-Thought Abandoner | 1.7s | CAUGHT | `DRAFT_WIPED_ON_RELOAD` |

## Findings

### [MEDIUM] Red border of shame (-10)

- **Code:** `RED_BORDER_OF_SHAME`
- **Persona:** `gremlin`
- **Evidence:** Typing "int" into #email instantly showed "INVALID EMAIL ADDRESS" with border-color rgb(255, 0, 0).
- **PLSE fix:** Validate the email on blur or submit, or after a 300 to 500 ms debounce. Never flag an address while the user is still typing the first characters.

### [MEDIUM] Coerced dummy accepted (-15)

- **Code:** `COERCED_DUMMY_ACCEPTED`
- **Persona:** `gremlin`
- **Evidence:** Phone "0000" was accepted with HTTP 201 and no warning or draft escape hatch. Entropy 0.00: Repeated single character "0" with entropy 0.00.
- **PLSE fix:** Add format-aware validation (digit count and pattern) with a helpful hint, plus an explicit save-draft path so users are not forced to invent dummy values.

### [HIGH] Raw server error leaked (-25)

- **Code:** `RAW_SERVER_ERROR_LEAKED`
- **Persona:** `gremlin`
- **Evidence:** Submitting amount "Aunty Bola (owes 5k)" returned HTTP 500 and rendered: "InternalServerError: SQLITE_MISMATCH expected REAL for amount, got string at OrderController.create (server.ts:42)"
- **PLSE fix:** Validate the amount schema at the API boundary, return a typed 422 JSON error, and show a friendly message with a support code. Keep stack traces server-side only.

### [LOW] Void state on submit (-10)

- **Code:** `VOID_STATE_ON_SUBMIT`
- **Persona:** `doubleclicker`
- **Evidence:** After click 1 the button stayed enabled and kept the label "Place order" for the whole 1200 ms+ request.
- **PLSE fix:** Disable the submit button or show a saving state immediately on submit, set aria-busy, and re-enable only after the request settles.

### [CRITICAL] Duplicate write on retry (-30)

- **Code:** `DUPLICATE_WRITE_ON_RETRY`
- **Persona:** `doubleclicker`
- **Evidence:** 3 clicks created 3 duplicate orders (before 0, after 3) on throttled 3G.
- **PLSE fix:** Require an Idempotency-Key header generated per form session, enforce a unique constraint on that key, and return the first result for retries.

### [HIGH] Draft wiped on reload (-20)

- **Code:** `DRAFT_WIPED_ON_RELOAD`
- **Persona:** `abandoner`
- **Evidence:** Page reload wiped unsaved customerName and amount (values "Mama Titi" and "12500" became empty).
- **PLSE fix:** Persist form fields to localStorage on input and restore them on load. Clear the draft only after a confirmed submit or an explicit discard action.

## Repeat Sins Recalled From Pinecone

| Finding Code | Previous Count | Last Seen |
| --- | --- | --- |
| `RED_BORDER_OF_SHAME` | 1 | 2026-12-26T04:50:11.979Z |
| `COERCED_DUMMY_ACCEPTED` | 1 | 2026-12-26T04:50:11.979Z |
| `RAW_SERVER_ERROR_LEAKED` | 1 | 2026-12-26T04:50:11.979Z |
| `VOID_STATE_ON_SUBMIT` | 1 | 2026-12-26T04:50:11.979Z |
| `DUPLICATE_WRITE_ON_RETRY` | 1 | 2026-12-26T04:50:11.979Z |
| `DRAFT_WIPED_ON_RELOAD` | 1 | 2026-12-26T04:50:11.979Z |

## Connector Delivery

| Connector | Status |
| --- | --- |
| GitHub | SKIPPED |
| Pinecone | MOCKED (payload saved locally) |
| Discord | SKIPPED |

_Posted by Scrooge via Fly.io Sprites zero-token connectors. No API key lives inside the Sprite._