# Tuck

**A free, private, local-first desktop household finance workspace for Israel (Hebrew RTL) — macOS & Windows.**

Tuck brings your Israeli bank accounts, credit cards, investments, employee RSUs, pension/hishtalmut, salary & tax picture, and manual assets (apartment, mortgage, loans) into one calm desktop app on your computer.

**Your financial data never leaves your computer.** Bank logins stay in your OS credential store (macOS Keychain / Windows DPAPI), everything is stored locally on your disk, and there is no cloud account or subscription.

![Tuck — Israeli Salary & Tax Workspace](docs/screenshots/tax-workspace.png)

<details>
<summary>More screenshots (Global ⌘K Search & Assets/Accounts — fictional demo data)</summary>

![Tuck — Global ⌘K Quick Search](docs/screenshots/command-palette.png)
![Tuck — Accounts, Credit Cards & Manual Assets](docs/screenshots/accounts-assets.png)

</details>

---

## Install on macOS

### What you need
- **Mac with Apple Silicon** (M1 / M2 / M3 / M4) running macOS *(Intel Macs are not packaged yet)*
- **Chrome, Brave, or Edge** installed on your Mac for automatic bank & card sync *(Safari isn't supported for automated bank sync)*
- **Optional**: Claude Code or Codex if you want the built-in AI advisor — Tuck works 100% without AI

### Download & Open
1. Download the latest `Tuck-*-arm64.dmg` from [GitHub Releases](https://github.com/tomslutsky/tuck/releases/latest).
2. Open the `.dmg` and drag **Tuck** into **Applications**.
3. **First launch (unsigned app)**: Tuck is not yet notarized with a paid Apple Developer certificate, so macOS will warn the first time you open it. You can allow it in either of two ways:
   - **Via System Settings (no Terminal)**: Try to open Tuck once → open **System Settings → Privacy & Security** → scroll to the bottom and click **Open Anyway**.
   - **Or via Terminal (one-time)**:
     ```bash
     xattr -cr /Applications/Tuck.app
     ```
4. Launch **Tuck** from Spotlight or Applications.

### First 5 Minutes
1. Open **מקורות וסנכרון** → **+ הוספת מקור** and connect your main bank and credit card(s). Each spouse can add their own login, even for the same card issuer (e.g., two Visa Cal accounts).
2. Let the first sync pull 12 months of history (runs locally in your browser; credentials stay in macOS Keychain — Tuck can only read statements, never move money).
3. *(Optional)* Import investments (IBKR Flex), employee RSUs (Schwab Excel), pension/hishtalmut (Masleka XML), or drag-and-drop a local Israeli payslip PDF (Hilan / Malam / Synel / Michpal) in **מס ושכר**.
4. Check the **תקינות** badge in the top bar (if a spouse's card is missing, Tuck flags the bank-vs-card gap automatically), review **תזרים חודשי** to set category budgets, and open **מנויים וקבועים** to spot forgotten subscriptions.

### Automatic Updates
Tuck checks GitHub Releases automatically and shows a clean update button in the top bar when a new version is ready. On macOS, click **עדכן והפעל מחדש** to download, verify the SHA-256 checksum, update `Tuck.app`, and relaunch. On Windows, click **הורדת גרסה חדשה** to download and run the latest `.exe` installer.

---

## Install on Windows (x64)

### What you need
- **Windows 10 or Windows 11 (64-bit `x64`)**
- **Microsoft Edge** (pre-installed on Windows), **Google Chrome**, or **Brave** for automatic bank & card sync
- **Optional**: Claude Code or Codex if you want the built-in AI advisor — Tuck works 100% without AI

### Download & Install
1. Download the latest `Tuck Setup *.exe` from [GitHub Releases](https://github.com/tomslutsky/tuck/releases/latest).
2. **First launch (unsigned build)**: Because Tuck is not yet signed with a paid Windows Authenticode certificate, Windows Defender SmartScreen will show a warning. Click **More info → Run anyway** to run the installer.
3. Follow the installer wizard (creates Start Menu and Desktop shortcuts). Your local SQLite database (`%APPDATA%\Tuck\tuck.db`) and Windows DPAPI-encrypted credentials stay strictly on your PC and are preserved across upgrades.

---

## What Tuck Does

- **All Your Israeli Accounts in One Place**
  - **Banks & Credit Cards**: Direct local sync for major Israeli banks and card issuers (Hapoalim, Leumi, Discount, Mizrahi, Max, Isracard, Visa Cal, Amex, etc.) with multi-login support per provider and daily background sync.
  - **Setup Health Check**: Reconciles bank card-settlement debits against imported card statements to surface missing cards, stale sources, and uncategorized transactions.
  - **Investments, Equity & Pension** *(optional)*: Interactive Brokers (IBKR Flex), Schwab RSUs (with Israeli Section 102 tax estimates), Masleka pension/hishtalmut XML imports, and Bank of Israel daily FX rates.
  - **Manual Assets & Liabilities**: Track real estate, vehicles, mortgages, and loans alongside your liquid accounts in Net Worth.
- **Clarity & Everyday Control**
  - **Monthly Cash Flow (`תזרים חודשי`) & Monthly Review (`סיכום חודש`)**: Separates regular operating spending, checking earmarks, one-offs, and card settlements — with category budgets, mid-month pace alerts, a 90-day cash floor, and a 1-click monthly summary.
  - **Subscriptions & Fixed Bills (`מנויים וקבועים`)**: Detects monthly, bi-monthly, and annual recurring charges (excluding installments and erratic retail spend), flags recent price hikes (FX-aware), and includes a built-in Israeli cancellation guide (Consumer Protection Law §13d).
  - **Israeli Salary & Tax (`מס ושכר`)**: Progressive 2025–2026 brackets, credit points calculator, Bituach Leumi cap, Amendment 277 surtax radar, Section 102 RSU 2-year split savings, and 100% local in-memory payslip PDF parsing (Hilan, Malam, Synel, Michpal — PDFs are never saved).
  - **Global Quick Search (`⌘K`) & Scenarios (`השוואות`)**: Jump to any page, account, subscription, or transaction instantly, and model 5-year household decisions.
- **Optional Private AI Advisor (Desktop + Mobile)**
  - **Desktop Assistant (`⌘J`)**: Connects to your existing Claude Code or Codex CLI with strictly read-only access (all changes require your click on an inline Confirmation Card with Undo).
  - **Mobile ChatGPT Access** *(optional)*: 1-click free personal deployment to your own Cloudflare Workers account (encrypted at rest, strictly read-only).
- **Your Data, Your Disk**
  - 1-click local backup & restore (**הגדרות → גיבוי ושחזור מקומי**), automatic safety snapshots before upgrades, and clean per-source removal.

---

## Privacy & Security

- **Local-only storage**: All financial data stays in a local SQLite database (`~/Library/Application Support/Tuck/tuck.db`). Backups are written with `0600` permissions.
- **OS Keychain**: Bank logins, IBKR Flex tokens, and relay tokens are stored in **macOS Keychain** — never in SQLite or plaintext files.
- **Read-only AI boundary**: The AI assistant has zero write tools, zero bank credentials, and zero raw account/policy/grant numbers.
- **In-memory payslip parsing**: Payslip PDFs are parsed locally in memory and never saved to disk or the database.
- See [SECURITY.md](SECURITY.md) for full details and private vulnerability reporting.

---

## For Developers & Contributors

Tuck is built with Electron, React, TypeScript, Drizzle ORM (`better-sqlite3`), tRPC v11 over sandboxed IPC, TanStack Query/Router/Form, and shadcn on Base UI (Hebrew RTL).

### Architecture

| Workspace | Purpose |
| --- | --- |
| `apps/desktop` | Electron + React + Vite + TanStack Router/Query + shadcn (Base UI, Hebrew RTL) |
| `apps/mcp-relay` | Stateless Hono + OAuth 2.1 + AES-256-GCM KV read-only MCP relay (Cloudflare Workers / Node) |
| `packages/backend` | Electron-free Drizzle ORM (`better-sqlite3`) + stateless `defineQuery`/`defineMutation`/`defineAction` + tRPC v11 router |
| `packages/mcp` | Privacy-hardened read-only MCP server (`@tuck/mcp/server` has zero native/Node DB deps) |
| `packages/collector` | Local Israeli bank/card scraper wrapper (`israeli-bank-scrapers`), Keychain store, and browser session manager |
| `packages/shared` | Shared Zod v4 contracts (`tuck.batch/v1`, `tuck.preset/v1`, `tuck.snapshot/v1`, `tuck.proposal/v1`), Israeli tax tables/engine, categories, and heuristics |
| `packages/cli` | Local CLI (`npm run cli -- ingest / validate / schema`) |

### Local Development

Requires **Node.js 22+** (see [`.nvmrc`](.nvmrc); `22.22.2+` avoids `EBADENGINE` warnings from `israeli-bank-scrapers`). On macOS, Xcode Command Line Tools (`xcode-select --install`) are required for building `better-sqlite3`.

```bash
npm install
npm run dev                        # Launch Tuck desktop in dev mode
npm test                           # Run full Vitest suite across all workspaces
npm run typecheck                  # Typecheck all 7 workspaces
npm -w @tuck/desktop run build   # Production renderer + Electron bundles
npm run package:mac                # Build unsigned arm64 .dmg + .zip in apps/desktop/release/
npm run package:win                # Build unsigned Windows x64 NSIS .exe in apps/desktop/release/
```

See [docs/PACKAGING.md](docs/PACKAGING.md) for production builds, macOS release publishing (`npm run release:mac`), `better-sqlite3` rebuilds, and [apps/mcp-relay/README.md](apps/mcp-relay/README.md) for local/Cloudflare relay deployment (`npm run deploy:relay`).

### Contributing & Building Connectors

Contributions are welcome — especially **new connectors** (CSV/XLSX presets, external `tuck.batch/v1` scripts, Israeli bank/card scrapers, and payslip PDF vendors).

- **[Contributing Guide](CONTRIBUTING.md)** — dev setup, workspace map, engineering rules, and step-by-step PR workflow.
- **[Connector Author's Guide](docs/CONNECTORS.md)** — 4 tiers from zero-code CSV/XLSX presets (`tuck.preset/v1`) and standalone scripts in any language (`tuck.batch/v1` + `npm run cli -- validate` / `ingest`) to built-in scrapers and payslip parsers.
- **[Runnable Starter Examples](examples/connectors/)** — CI-validated JSON examples and Node/Python connector starters.
- **[Security Policy](SECURITY.md)** — privacy invariants and private vulnerability reporting.
- **[Contributor License Agreement](CLA.md)** — required for external Pull Requests.
