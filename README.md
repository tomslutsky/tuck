# Tuck

**A private, local-first macOS household finance workspace (Hebrew RTL).**

Tuck brings Israeli banks & credit cards, brokerage accounts (IBKR Flex), employee RSUs (Schwab + Section 102 tax), and Israeli pension/hishtalmut (Masleka) into a single local SQLite database on your Mac — paired with monthly cashflow, tax-aware net worth, 5-year decision scenarios, an embedded local AI advisor, and optional 24/7 ChatGPT mobile access via an encrypted read-only Cloudflare Worker relay.

**Your financial data never leaves your computer** unless you explicitly enable the sanitized, read-only mobile relay.

---

## Features

- **Unified Israeli Household Picture**
  - **Banks & Credit Cards**: Direct local scraping via `israeli-bank-scrapers` (Hapoalim, Leumi, Discount, Mizrahi, Max, Isracard, Visa Cal, Amex, etc.) using your existing Chrome/Brave/Edge browser, plus daily background sync with missed-gap catch-up.
  - **Investments & Equity**: Interactive Brokers (IBKR Flex Query), Schwab Equity Award Center (`.xlsx` import with vesting schedules & Israeli Section 102 lockup/tax estimates), Bank of Israel daily FX rates, and Yahoo Finance live symbol quotes.
  - **Pension & Hishtalmut**: Masleka XML/ZIP import separated into accessible, locked medium-term, and retirement buckets.
  - **Extensible Imports**: Drag-and-drop `famfin-batch.json` (`famfin.batch/v1`), declarative CSV/XLSX column-mapper presets (`famfin.preset/v1`), and a `famfin ingest` CLI.
- **Clarity & Decisions**
  - **Monthly Cash Flow (`תזרים חודשי`)**: 4-layer model separating operating spending, checking earmarks, one-offs, and internal card settlements — plus a 90-day forward cash floor.
  - **After-Tax Net Wealth**: Estimates real net wealth across liquid cash, brokerage capital gains, Section 102 RSUs, and pension/hishtalmut.
  - **Saved Scenarios**: Compare baseline vs. life decisions (higher rent, sabbatical, home purchase) over a 5-year horizon.
  - **Return-Visit Diff (`מה השתנה?`)**: Highlights material changes since your last visit without noise.
- **Private AI Advisor (Desktop + Mobile)**
  - **Desktop Assistant (`⌘J`)**: Runs locally via your existing **Claude Code** or **Codex** CLI over a strictly `{ readonly: true }` MCP server (`packages/mcp`) with opaque account aliases and PII redaction. Writes only happen via human-confirmed inline Proposal Cards with atomic Undo.
  - **Mobile ChatGPT Relay (`apps/mcp-relay`)**: Optional 1-click free deployment to **Cloudflare Workers + KV** (AES-256-GCM encrypted at rest, rate-limited OAuth 2.1 PKCE, strictly read-only).
- **Data Ownership**
  - 1-click WAL-safe local SQLite backup & restore (`Settings → גיבוי ושחזור מקומי`), automatic pre-migration & pre-restore `.bak` snapshots, and clean per-source / per-batch deletion.

---

## Install on macOS (Apple Silicon)

1. Download the latest `Tuck-*-arm64.dmg` from [GitHub Releases](https://github.com/tomslutsky/tuck/releases/latest).
2. Open the `.dmg` and drag **Tuck** into **Applications**.
3. Because releases are currently unsigned, clear macOS's download quarantine flag once in Terminal:
   ```bash
   xattr -cr /Applications/Tuck.app
   ```
4. Launch **Tuck** from Spotlight or Applications.

### Updates
Tuck quietly checks GitHub Releases every hour and shows an in-app update toast when a new version is available. Click **עדכן והפעל מחדש** to download, verify the SHA-256 checksum against `SHA256SUMS.txt`, strip quarantine automatically, swap `Tuck.app`, and relaunch.

---

## Privacy & Security

- **Local-only storage**: SQLite database stored locally (`~/Library/Application Support/FamFin/famfin.db`, `0600` backups); bank credentials, IBKR Flex tokens, and relay publish tokens stored in **macOS Keychain**.
- **Read-only AI boundary**: Both the local MCP server and the optional Cloudflare relay expose zero write tools, zero bank credentials, and zero raw account/policy/grant numbers.
- **Redacted crash logs**: Local main-process error logs (`userData/logs/main.log`) automatically redact Bearer tokens, cookies, and API keys.

---

## Architecture

| Workspace | Purpose |
| --- | --- |
| `apps/desktop` | Electron + React + Vite + TanStack Router/Query + shadcn (Base UI, Hebrew RTL) |
| `apps/mcp-relay` | Stateless Hono + OAuth 2.1 + AES-256-GCM KV read-only MCP relay (Cloudflare Workers / Node) |
| `packages/backend` | Electron-free Drizzle ORM (`better-sqlite3`) + stateless `defineQuery`/`defineMutation`/`defineAction` + tRPC v11 router |
| `packages/mcp` | Privacy-hardened read-only MCP server (`@famfin/mcp/server` has zero native/Node DB deps) |
| `packages/collector` | Local Israeli bank/card scraper wrapper, Keychain store, and browser session manager |
| `packages/shared` | Shared Zod v4 contracts (`famfin.batch/v1`, `famfin.preset/v1`, `famfin.snapshot/v1`, `famfin.proposal/v1`), categories, and heuristics |
| `packages/cli` | CLI utilities (`famfin ingest`, `famfin schema`) |

---

## Local Development

Requires **Node.js 22+**.

```bash
npm install
npm run dev          # Launch Tuck desktop in dev mode
npm test             # Run full Vitest suite across all workspaces
npm run typecheck    # Typecheck all 7 workspaces
npm run package:mac  # Build unsigned arm64 .dmg + .zip in apps/desktop/release/
```

To deploy your own free personal mobile MCP relay to Cloudflare Workers directly from the CLI (or use the 1-click button inside **Settings → חיבור לנייד**):

```bash
npm run deploy:relay
```
