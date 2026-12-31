# `@famfin/mcp-relay`

Stateless, read-only cloud MCP snapshot relay for 24/7 ChatGPT & Claude mobile access ([D20](../../docs/DECISIONS.md#d20--embedded-local-agent-assistant-over-a-shared-read-only-mcp-tool-layer)).

## Security & Privacy Model

- **Read-only only**: Exposes ONLY the 10 read-only FamFin MCP tools via `@famfin/mcp/server`. Zero `propose_*` write tools, zero SQLite (`better-sqlite3`), and zero bank credentials.
- **Sanitized snapshots**: Accepts only validated `famfin.snapshot/v1` payloads (`@famfin/shared`) with opaque aliases and redacted descriptions — raw account numbers, policy numbers, grant IDs, memos, and private notes are rejected at the HTTP boundary.
- **Dual auth**:
  - `POST /api/snapshot` requires `Authorization: Bearer $FAMFIN_RELAY_PUBLISH_TOKEN` (constant-time verified).
  - `/mcp` requires an OAuth 2.1 Bearer access token minted via PKCE `S256` + Dynamic Client Registration (`/oauth/register` → `/oauth/authorize` → `/oauth/token`) gated by `FAMFIN_RELAY_PASSPHRASE`.

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `FAMFIN_RELAY_BASE_URL` | Recommended | Public HTTPS origin of the relay (e.g. `https://famfin-relay.example.com`). Defaults to `http://localhost:$PORT`. |
| `FAMFIN_RELAY_PUBLISH_TOKEN` | Yes | Long random bearer token used by the FamFin desktop app to push `POST /api/snapshot`. |
| `FAMFIN_RELAY_PASSPHRASE` | Yes | Household passphrase entered on `/oauth/authorize` when connecting ChatGPT or Claude mobile. |
| `FAMFIN_RELAY_TOKEN_SECRET` | Yes | Random HMAC-SHA256 secret (≥32 bytes) used to sign OAuth clients, auth codes, and access tokens (and derive the default snapshot encryption key). |
| `FAMFIN_RELAY_ENCRYPTION_KEY` | No | Optional dedicated secret for AES-256-GCM encryption of `snapshot.json.enc` at rest (defaults to deriving from `FAMFIN_RELAY_TOKEN_SECRET`). |
| `FAMFIN_RELAY_DATA_DIR` | No | Directory where encrypted `snapshot.json.enc` is atomically stored with `0600` permissions (defaults to `./data`). |
| `PORT` | No | HTTP listen port (defaults to `8787`). |
| `HOST` | No | Bind hostname (defaults to `0.0.0.0`). |

## Free 1-Command Deploy (Cloudflare Workers + KV)

Deploy to Cloudflare Workers' free tier (100k requests/day, 1 GB KV, always-on HTTPS, no credit card):

```bash
npm run deploy:relay
```

The script logs you into Cloudflare, creates the `FAMFIN_SNAPSHOT_KV` namespace, generates strong random secrets (AES-256-GCM encryption at rest in KV), deploys the Worker, uploads all secrets directly to Cloudflare, and prints the exact URL + token to paste into Tuck Desktop and ChatGPT.

To redeploy after pulling code updates:

```bash
npm run deploy:relay -- --redeploy
```

## Local Development & Testing

Run the relay test suite:

```bash
npx vitest run apps/mcp-relay/src/relay.test.ts
```

Run the relay server locally:

```bash
FAMFIN_RELAY_BASE_URL="http://localhost:8787" \
FAMFIN_RELAY_PUBLISH_TOKEN="$(openssl rand -hex 32)" \
FAMFIN_RELAY_PASSPHRASE="change-me-household-passphrase" \
FAMFIN_RELAY_TOKEN_SECRET="$(openssl rand -hex 32)" \
FAMFIN_RELAY_DATA_DIR="./.tmp-relay-data" \
npm -w @famfin/mcp-relay run start
```

Check status:

```bash
curl -s http://localhost:8787/health
```

## Endpoints

- `GET /health` — `{ ok, hasSnapshot, generatedAt }`
- `POST /api/snapshot` — Authenticated desktop snapshot upload (`famfin.snapshot/v1`)
- `GET /.well-known/oauth-protected-resource` — RFC 9728 protected resource metadata
- `GET /.well-known/oauth-authorization-server` — RFC 8414 authorization server metadata
- `POST /oauth/register` — RFC 7591 Dynamic Client Registration
- `GET /oauth/authorize` & `POST /oauth/authorize` — Passphrase confirmation & PKCE `S256` code grant
- `POST /oauth/token` — PKCE `S256` verification & HMAC-SHA256 Bearer token issuance
- `ALL /mcp` — Stateless Streamable HTTP MCP endpoint (10 read-only tools)
