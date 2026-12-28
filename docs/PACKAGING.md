# Packaging FamFin for macOS

FamFin packages `apps/desktop` into an unsigned Apple Silicon (`arm64`) `.dmg` using `electron-builder`.

## Building the `.dmg`

From the repository root:

```bash
npm run package:mac
```

Or directly in the desktop workspace:

```bash
npm -w @famfin/desktop run package:mac
```

This runs typechecking, builds the Vite renderer and Electron/MCP bundles (`dist/renderer` and `dist/electron`), rebuilds native modules (`better-sqlite3`) for Electron's Node ABI, and writes artifacts under `apps/desktop/release/` (gitignored):

- `apps/desktop/release/FamFin-<version>-arm64.dmg` — distributable disk image
- `apps/desktop/release/mac-arm64/FamFin.app` — unpacked macOS application bundle

### Bundled runtime assets

- **Drizzle SQL migrations** (`dist/electron/drizzle/**`) are unpacked to `app.asar.unpacked` and resolved automatically when `app.isPackaged` is true.
- **FamFin MCP server** (`dist/electron/famfin-mcp.mjs`) and its external runtime modules (`better-sqlite3`, `zod`) are unpacked to `app.asar.unpacked`. When spawning the MCP server for Codex or Claude Code, FamFin invokes its own Electron binary with `ELECTRON_RUN_AS_NODE=1`, so no separate Node.js installation is required on the target Mac.

## Installing an unsigned build on another Mac

Because local builds use `identity: null` (unsigned and unnotarized), macOS Gatekeeper will quarantine the downloaded `.dmg` / `.app` on first launch.

1. Open the `.dmg` and drag **FamFin** into **Applications**.
2. Clear Gatekeeper quarantine using **either** option:
   - **Finder / System Settings**: Right-click `FamFin.app` in `/Applications` → **Open** (or try opening it once, then go to **System Settings → Privacy & Security** and click **Open Anyway**).
   - **Terminal**:
     ```bash
     xattr -cr /Applications/FamFin.app
     ```
3. Launch **FamFin** from Applications. All financial data, SQLite storage, and Keychain credentials stay strictly local on that Mac.
