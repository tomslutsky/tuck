# Packaging, Releasing & Deploying Tuck

Tuck packages `apps/desktop` into an unsigned Apple Silicon (`arm64`) `.dmg` and `.zip` for macOS and an unsigned `x64` NSIS `.exe` installer for Windows using `electron-builder`, and includes an optional read-only mobile MCP relay (`apps/mcp-relay`) deployable to Cloudflare Workers.

---

## 1. Verify the Production Desktop Bundle

To build the Vite renderer and Electron bundles without creating a `.dmg`:

```bash
npm -w @tuck/desktop run build
```

(Or `npm run build` from the repo root to run `npm run typecheck` across all 7 workspaces followed by the desktop build.)

This outputs:

- `apps/desktop/dist/renderer/` — Vite production renderer bundle
- `apps/desktop/dist/electron/main.mjs` & `preload.cjs` — Electron main and preload bundles
- `apps/desktop/dist/electron/tuck-mcp.mjs` — embedded local read-only MCP server
- `apps/desktop/dist/electron/drizzle/` — SQLite Drizzle migrations
- `apps/desktop/dist/electron/mcp-relay/` — bundled Cloudflare Worker + deploy script

---

## 2. Package Locally for macOS (`.dmg` & `.zip`)

From the repository root:

```bash
npm run package:mac
```

(Equivalent to `npm -w @tuck/desktop run package:mac`.)

This runs `build`, rebuilds native modules (`better-sqlite3`) for Electron's Node ABI, and writes unsigned Apple Silicon (`arm64`) artifacts under `apps/desktop/release/` (gitignored):

- `apps/desktop/release/Tuck-<version>-arm64.dmg` — distributable disk image (plus `.dmg.blockmap`)
- `apps/desktop/release/Tuck-<version>-arm64-mac.zip` — archive used by the in-app OTA updater (plus `.zip.blockmap`)
- `apps/desktop/release/mac-arm64/Tuck.app` — unpacked macOS application bundle

> **Tip after packaging:** Because `electron-builder` rebuilds `better-sqlite3` for Electron's ABI, if `npm test` later fails with a `NODE_MODULE_VERSION` mismatch in plain Node.js, run `npm rebuild better-sqlite3`.

### Bundled runtime assets

Configured in [apps/desktop/electron-builder.yml](../apps/desktop/electron-builder.yml):

- **Drizzle SQL migrations** (`dist/electron/drizzle/**`) are unpacked to `app.asar.unpacked` so Drizzle can read `.sql` files from disk when `app.isPackaged` is true.
- **Local MCP server** (`dist/electron/tuck-mcp.mjs`) and its external runtime modules (`better-sqlite3`, `zod`) are unpacked to `app.asar.unpacked`. When spawning the MCP server for Codex or Claude Code, Tuck invokes its own Electron binary with `ELECTRON_RUN_AS_NODE=1`, so no separate Node.js installation is required on the target Mac.
- **Mobile MCP relay bundle** (`dist/electron/mcp-relay/**`) is unpacked to `app.asar.unpacked` so **Settings → חיבור לנייד** can deploy directly to Cloudflare Workers from the packaged app.

---

## 3. Installing an Unsigned Build on Another Mac

Because local and GitHub Releases builds currently use `identity: null` (unsigned and unnotarized), macOS Gatekeeper quarantines downloaded `.dmg` / `.app` bundles on first launch:

1. Open `Tuck-<version>-arm64.dmg` and drag **Tuck** into **Applications**.
2. Clear the macOS quarantine flag once in Terminal:
   ```bash
   xattr -cr /Applications/Tuck.app
   ```
   *(Alternatively: right-click `Tuck.app` in `/Applications` → **Open**, or go to **System Settings → Privacy & Security** and click **Open Anyway**.)*
3. Launch **Tuck** from Spotlight or Applications. Your local SQLite database (`~/Library/Application Support/Tuck/tuck.db`) and macOS Keychain credentials stay strictly local and are preserved across upgrades.

---

## 4. Publishing a GitHub Release (`npm run release:mac`)

Maintainers normally publish macOS releases locally in ~90 seconds via [scripts/release-mac.mjs](../scripts/release-mac.mjs) (requires the GitHub CLI `gh` authenticated with push/release access):

1. Bump `"version"` in `apps/desktop/package.json` and commit/push to `main`.
2. Run:
   ```bash
   npm run release:mac
   ```

`scripts/release-mac.mjs` automatically:
1. Cleans stale `.dmg`, `.zip`, `.blockmap`, and `SHA256SUMS.txt` files in `apps/desktop/release/`.
2. Runs `npm run typecheck` and `npm test`.
3. Runs `npm run package:mac` to build `Tuck-<version>-arm64.dmg` and `Tuck-<version>-arm64-mac.zip`.
4. Generates `apps/desktop/release/SHA256SUMS.txt` (verified by Tuck's in-app OTA updater before applying an update).
5. Creates or updates the `v<version>` GitHub Release with `gh release create` / `gh release upload --clobber`.

A manual GitHub Actions workflow also exists at [.github/workflows/release.yml](../.github/workflows/release.yml) (`workflow_dispatch`), including a `release-win` job on `windows-latest` that builds `npm run package:win`, generates `SHA256SUMS-win.txt`, and attaches the `x64` NSIS `.exe` installer to the specified release tag (`tag` input, e.g. `v0.5.1`).

---

## 5. Testing & Deploying the Mobile MCP Relay (`apps/mcp-relay`)

The optional mobile relay (`apps/mcp-relay`) is a stateless, read-only Hono + OAuth 2.1 PKCE server that serves encrypted `tuck.snapshot/v1` payloads to ChatGPT / Claude mobile.

### Run relay unit tests

```bash
npx vitest run apps/mcp-relay/src/relay.test.ts
```

### Run the relay locally (Node.js)

```bash
TUCK_RELAY_BASE_URL="http://localhost:8787" \
TUCK_RELAY_PUBLISH_TOKEN="$(openssl rand -hex 32)" \
TUCK_RELAY_PASSPHRASE="change-me-household-passphrase" \
TUCK_RELAY_TOKEN_SECRET="$(openssl rand -hex 32)" \
TUCK_RELAY_DATA_DIR="./.tmp-relay-data" \
npm -w @tuck/mcp-relay run start
```

Verify health:

```bash
curl -s http://localhost:8787/health
```

### Deploy to Cloudflare Workers (Free Tier)

```bash
npm run deploy:relay
```

The interactive script (`apps/mcp-relay/scripts/deploy-cloudflare.mjs`) authenticates with Cloudflare via Wrangler, creates the `TUCK_SNAPSHOT_KV` namespace, writes a gitignored `apps/mcp-relay/wrangler.local.toml`, generates random AES-256-GCM / OAuth secrets, uploads them as Worker secrets, and prints the Relay URL, Publish Token, and Passphrase.

To redeploy after pulling code updates:

```bash
npm run deploy:relay -- --redeploy
```

See [apps/mcp-relay/README.md](../apps/mcp-relay/README.md) for the full environment variable and endpoint reference.
