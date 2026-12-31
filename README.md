# Tuck

**A private, local-first macOS household finance workspace (Hebrew RTL).**

Tuck brings Israeli banks & credit cards, brokerage accounts (IBKR Flex), employee RSUs (Schwab + Section 102 tax), and Israeli pension/hishtalmut (Masleka) into a single local SQLite database on your Mac — paired with monthly cashflow, tax-aware net worth, 5-year decision scenarios, an embedded local AI advisor, and optional 24/7 ChatGPT mobile access via an encrypted read-only Cloudflare Worker relay.

**Your financial data never leaves your computer** unless you explicitly enable the sanitized, read-only mobile relay.

---

## Features

- **Unified Israeli Household Picture**
  - **Banks & Credit Cards**: Direct local scraping via `israeli-bank-scrapers` (Hapoalim, Leumi, Discount, Mizrahi, Max, Isracard, Visa Cal, Amex, etc.) using your existing Chrome/Brave/Edge browser — supporting **multiple logins per provider** (e.g. both spouses' Visa Cal accounts) plus daily background sync with missed-gap catch-up.
  - **Setup & Data Health Check**: Reconciles bank card-settlement debits against imported card statements to surface missing cards, stale sources, and uncategorized transactions in a dismissible navbar health dialog.
  - **Investments & Equity**: Interactive Brokers (IBKR Flex Query), Schwab Equity Award Center (`.xlsx` import with vesting schedules & Israeli Section 102 lockup/tax estimates), Bank of Israel daily FX rates, and Yahoo Finance live symbol quotes.
  - **Pension & Hishtalmut**: Masleka XML/ZIP import separated into accessible, locked medium-term, and retirement buckets.
  - **Extensible Imports**: Drag-and-drop `famfin-batch.json` (`famfin.batch/v1`), declarative CSV/XLSX column-mapper presets (`famfin.preset/v1`), and a `famfin ingest` CLI.
- **Clarity & Decisions**
  - **Monthly Cash Flow (`תזרים חודשי`) & Smart Monthly Review (`סיכום חודש`)**: 4-layer model separating operating spending, checking earmarks, one-offs, and internal card settlements — plus per-category monthly budgets with mid-month pace alerts (also surfaced on Overview), a 90-day forward cash floor, and a 1-click Monthly Review dialog with AI analysis.
  - **Subscriptions & Fixed Bills (`מנויים וקבועים`)**: Automatic detection of monthly, bi-monthly, and annual recurring charges (excluding installments and erratic retail spend), split into cancelable subscriptions vs. fixed household bills, FX-aware recent price-hike alerts, expandable charge history, SQLite-persisted overrides/dismissals, and a built-in Israeli cancellation guide (Consumer Protection Law §13d).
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

### First 5 Minutes
1. Go to **מקורות וסנכרון** → **+ הוספת מקור** and connect your main bank + credit card(s) (each spouse can add their own login even for the same card issuer).
2. Let the first sync pull 12 months of history (runs locally in your browser; credentials stay in macOS Keychain).
3. Check the **Health Check** badge in the top bar (if a spouse's card is missing, Tuck flags the bank-vs-card gap automatically), review **תזרים חודשי** to set a few category budgets, and open **מנויים וקבועים** to spot forgotten subscriptions.

### Updates
Tuck quietly checks GitHub Releases every hour (and on window focus) and shows an in-app update toast when a new version is available. Click **עדכן והפעל מחדש** to download, verify the SHA-256 checksum against `SHA256SUMS.txt`, strip quarantine automatically, swap `Tuck.app`, and relaunch.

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

Requires **Node.js 22+** (see `.nvmrc`; **22.22.2+** is recommended to avoid `EBADENGINE` warnings from `israeli-bank-scrapers`) and **npm**. On macOS, install Xcode Command Line Tools (`xcode-select --install`) if `better-sqlite3` needs to compile natively.

```bash
npm install
npm run dev          # Launch Tuck desktop in dev mode
npm test             # Run full Vitest suite across all workspaces
npm run typecheck    # Typecheck all 7 workspaces
npm run build        # Typecheck + build production renderer & Electron bundles
npm run format       # Format code with Prettier
npm run package:mac  # Build unsigned arm64 .dmg + .zip in apps/desktop/release/
```

See **[docs/PACKAGING.md](docs/PACKAGING.md)** for full production build, unsigned macOS install (`xattr -cr`), and release (`npm run release:mac`) instructions.

To deploy your own free personal mobile MCP relay to Cloudflare Workers directly from the CLI (or use the 1-click button inside **Settings → חיבור לנייד**):

```bash
npm run deploy:relay
```

See **[apps/mcp-relay/README.md](apps/mcp-relay/README.md)** for local relay testing and configuration.

---

## Contributing & Building Connectors

Contributions are very welcome — especially **new connectors** (CSV/XLSX presets, external `famfin.batch/v1` scripts, Israeli bank/card scrapers, and payslip PDF vendors).

- **[Contributing Guide](CONTRIBUTING.md)** — dev setup, workspace map, engineering rules, and PR checklist.
- **[Connector Author's Guide](docs/CONNECTORS.md)** — 4 tiers from zero-code CSV presets (`famfin.preset/v1`) and standalone scripts in any language (`famfin.batch/v1` + `famfin validate` / `famfin ingest`) to built-in scrapers and payslip parsers.
- **[Runnable Starter Examples](examples/connectors/)** — CI-validated JSON examples and a minimal Node.js connector starter.
- **[Security Policy](SECURITY.md)** — privacy invariants and private vulnerability reporting.
- **[Contributor License Agreement](CLA.md)** — required for external Pull Requests.
