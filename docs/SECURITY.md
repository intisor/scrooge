# Security and Zero-Token Model

## 1. Goal

The Sprite is treated as an untrusted execution zone. Even if the target app, Playwright, or generated code is compromised, no provider credential can leak because none exists inside the Sprite.

## 2. Threat model

| Threat | Mitigation |
| --- | --- |
| Malicious or buggy code reads tokens from `process.env` | No provider tokens are placed in the Sprite; code only reads non-secret configuration (`DEMO_PORT`, `DISCORD_CHANNEL_ID`) |
| Token leaks through logs or crash dumps | Gateway injects credentials on the way out; the Sprite never receives them |
| Compromised agent calls arbitrary provider endpoints | Connectors are deny-by-default and scoped by policy in the Fly.io dashboard |
| Connector not attached and run crashes | Discovery failure is non-fatal; payload is saved locally and the run continues |
| Unauthorized Sprite uses a connector | Access policies restrict which Sprites can use each connector |

## 3. Zero-token flow

```mermaid
sequenceDiagram
    participant S as Sprite (Scrooge)
    participant E as sprite-env
    participant G as Sprites Connector Gateway
    participant P as GitHub / Pinecone / Discord
    S->>E: sprite-env connectors find github
    E-->>S: https://.../gateway/github/<connection_id>
    S->>G: POST <gateway>/repos/owner/repo/issues/12/comments
    Note over S,G: No Authorization header from Sprite
    G->>G: Authenticate Sprite identity + check access policy
    G->>P: Forward with stored OAuth token / API key
    P-->>G: Response
    G-->>S: Streamed response
```

Rules enforced in code:

1. `src/connectors/gateway.ts` is the only place that discovers gateway URLs and performs gateway HTTP calls.
2. `postToGateway` sends only `Content-Type: application/json`; it never sets `Authorization`.
3. No module in `src/` reads `GITHUB_TOKEN`, `PINECONE_API_KEY`, `DISCORD_WEBHOOK_URL`, or similar names.
4. Connector failures never print secrets; reasons are limited to exit codes, timeouts, and gateway HTTP status.

## 4. Connector discovery and fallback

`discoverConnector(provider)` runs `sprite-env connectors find <provider>` with a 3 second timeout.

- Success with a URL: returns `{ available: true, gatewayUrl }`.
- No URL: returns `{ available: false, reason }`.
- Missing CLI or timeout: returns `{ available: false, reason, setupLink? }`.

When unavailable:

- GitHub: result `mocked` (or `skipped` if repo/PR number are not set); the exact comment payload is saved to `artifacts/<runId>/github-payload.json` and `artifacts/latest/github.json`.
- Pinecone: result `mocked`; the upsert payload is saved the same way, and local repeat-sin memory is updated in `artifacts/pinecone-memory.json`.
- Discord: result `mocked`; the embed payload is saved to `artifacts/<runId>/discord-payload.json` and `artifacts/latest/discord.json`.

The dashboard banner always states the invariant visibly: `SECRETS IN SPRITE: 0 | CONNECTORS: GATEWAY-ONLY | CHECKPOINTS RESTORED: N`.

## 5. Data handling

- **Screenshots** may contain form inputs from the demo shop (fake names like "Aunty Bola"). Do not point Scrooge at pages with real personal data without permission.
- **Verdicts** contain target URL, findings, and evidence text. They are written under `artifacts/` (gitignored). Review before publishing artifacts publicly.
- **Pinecone metadata** stores only `repo`, `findingCode`, `persona`, and `timestamp`. No user input or screenshots are stored in the vector database.
- **GitHub comments** contain the markdown audit only.
- **Discord embeds** contain score, tier, target URL, and the top 3 finding summaries.

## 6. Network behavior

- Local mode makes no outbound calls to providers. `sprite-env` is attempted and expected to fail fast when not inside a Sprite.
- The dashboard binds `0.0.0.0` for Sprite service exposure and has no authentication in this version. It is intended for a demo URL; do not expose it publicly with sensitive artifacts.
- Playwright runs headless Chromium against the configured target URL only.
- `SPRITE_BIN` and `SPRITE_ENV_BIN` are non-secret executable paths. Do not point them at scripts that print or store tokens. Cross-Sprite restore uses the `sprite` CLI control-plane identity; keep that CLI access on the machine or runner that starts the audit and out of target app code.

## 7. Verification checklist

Run inside the Sprite before submission:

```bash
env | grep -E 'GITHUB_TOKEN|PINECONE_API_KEY|DISCORD_WEBHOOK_URL|OPENAI_API_KEY' || echo "OK: no secrets in Sprite"
grep -rn "GITHUB_TOKEN\|PINECONE_API_KEY\|DISCORD_WEBHOOK_URL" src/ || echo "OK: code never references provider secrets"
sprite-env connectors find github
sprite-env connectors find pinecone
sprite-env connectors find discord
```

Expected: no secret variables printed, no provider secret references in `src/`, and a gateway URL for each attached connector.

## 8. Incident response

If a connector credential is suspected to be exposed:

1. Revoke and rotate the credential in the provider console.
2. Update the connector in the Fly.io dashboard.
3. Remove any run artifacts that may contain sensitive evidence.
4. Check the Sprite access policy to confirm only intended Sprites can call the connector.
