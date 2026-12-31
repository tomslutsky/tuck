# Contributing to Tuck

Thank you for your interest in contributing to **Tuck**! Whether you want to add a new financial connector, support another Israeli payslip format, improve Hebrew RTL UX, or fix a bug — this guide will get you up and running quickly.

> **Building a new connector?** Jump straight to [docs/CONNECTORS.md](docs/CONNECTORS.md) and the runnable templates in [examples/connectors/](examples/connectors/).
>
> **OS support for contributors:** `typecheck`, `npm test`, `@tuck/desktop` builds, and Tier 1/2/4 connectors run on **macOS, Linux, and Windows** (CI runs on `ubuntu-latest`). Only live macOS Keychain scraping and `.dmg` packaging require macOS.

---

## Prerequisites

- **Node.js 22+** and **npm** — the repo includes an [`.nvmrc`](.nvmrc) (`22`). Node **22.22.2+** is recommended to avoid harmless `EBADENGINE` warnings from `israeli-bank-scrapers` on earlier 22.x releases.
- **macOS Xcode Command Line Tools** (`xcode-select --install`) — required by `node-gyp` if `better-sqlite3` needs to compile natively for your Node/Electron ABI instead of using a prebuilt binary.
- **Chromium-based browser (Chrome, Brave, or Edge)** — only needed when testing live Israeli bank/card scraping locally (`packages/collector`).

---

## Local Development Setup

```bash
git clone https://github.com/tomslutsky/tuck.git
cd tuck
nvm use              # Optional: switch to Node 22 via .nvmrc
npm install

npm run dev          # Launch Tuck desktop in dev mode (Vite + Electron watch)
npm run typecheck    # Typecheck all 7 workspaces
npm test             # Run the full Vitest suite across all workspaces
npm -w @tuck/desktop run build   # Verify production renderer + Electron bundles
```

> **Troubleshooting `better-sqlite3` ABI mismatch:** Running `npm run package:mac` rebuilds `better-sqlite3` for Electron's Node ABI. If `npm test` later fails with a `NODE_MODULE_VERSION` mismatch in plain Node.js, run `npm rebuild better-sqlite3`.

### Formatting, Linting & CI Expectations

- **CI checks (`.github/workflows/ci.yml`)**: Every push and pull request targeting `main` runs:
  1. `npm ci`
  2. `npm run typecheck`
  3. `npm test`
  4. `npm -w @tuck/desktop run build`
- **Formatting**: Run `npm run format` (Prettier, configured in [`.prettierrc`](.prettierrc)) to keep formatting consistent.
- **ESLint**: `npm run lint` runs `npm run typecheck` plus ESLint (`eslint.config.mjs`). ESLint is not yet enforced in CI while pre-existing rule cleanup is underway — check only the files you touch with `npx eslint <path/to/changed-file.ts>`.

### Production Builds & Mobile Relay

- **Desktop packaging & releases**: See [docs/PACKAGING.md](docs/PACKAGING.md) for `npm run package:mac`, unsigned `.dmg` / `.zip` output paths, `xattr -cr /Applications/Tuck.app`, and `npm run release:mac`.
- **Mobile MCP relay (`apps/mcp-relay`)**: Run `npx vitest run apps/mcp-relay/src/relay.test.ts` to test locally, or see [apps/mcp-relay/README.md](apps/mcp-relay/README.md) for running locally and deploying via `npm run deploy:relay`.

---

## Workspace Map

| Workspace | Responsibility |
| --- | --- |
| `packages/shared` | Pure Zod v4 contracts (`tuck.batch/v1`, `tuck.preset/v1`, `tuck.snapshot/v1`, `tuck.proposal/v1`), canonical categories, Israeli tax tables & engine (`src/tax/`). Zero Node/Electron dependencies. |
| `packages/backend` | Electron-free Drizzle ORM (`better-sqlite3`), migrations (`drizzle/`), stateless `defineQuery` / `defineMutation` / `defineAction` functions, payslip PDF parser, and tRPC v11 router. |
| `packages/collector` | Local Israeli bank & credit card scraper wrapper (`israeli-bank-scrapers`), Keychain secret store, and persistent browser session manager. |
| `packages/cli` | Local CLI (`tuck ingest`, `tuck validate`, `tuck schema`, `--reset-session`). Run via `npm run cli -- <args>` or `npx tsx packages/cli/src/cli.ts <args>`. |
| `packages/mcp` | Strictly read-only MCP server (`@tuck/mcp/server` has zero native DB deps). |
| `apps/desktop` | Electron main/preload + React + Vite + TanStack Router/Query + shadcn (Base UI, Hebrew RTL). |
| `apps/mcp-relay` | Stateless Hono + OAuth 2.1 PKCE + AES-256-GCM KV read-only mobile MCP relay (Cloudflare Workers). |

---

## Core Engineering Rules

1. **Privacy first — NEVER commit real financial data**:
   - All tests, fixtures, examples, screenshots, and PR descriptions MUST use **100% fictional data** (never real bank statements, account numbers, IBKR Flex XMLs, Masleka XMLs, or payslip PDFs).
2. **Keep `packages/backend` free of Electron imports**:
   - The backend must stay runnable in plain Node.js for Vitest, CLI, and MCP.
3. **Monetary amounts in SQLite**:
   - Always store monetary values as **integer minor units** (agorot / cents) using `toMinorUnits` / `fromMinorUnits` (`packages/backend/src/money.ts`).
4. **UI primitives (shadcn on Base UI + Hebrew RTL)**:
   - Install missing shadcn primitives via `npx shadcn@latest add <component>` inside `apps/desktop` instead of hand-rolling UI primitives.
   - Use Tailwind logical properties (`ps-*`, `pe-*`, `ms-*`, `me-*`, `text-start`) so RTL stays clean.
   - Wrap numeric currency/date values in `<bdi dir="ltr">` with `tabular-nums`.
   - Use TanStack Form + Zod validation with accessible `Field` / `FieldError` for forms.
5. **TypeScript style**:
   - Prefer return-type inference; omit redundant explicit return types unless needed for public boundaries, type guards, or recursion.
6. **Database migrations**:
   - Every schema change in `packages/backend/src/schema.ts` requires a sequential SQL migration in `packages/backend/drizzle/` registered in `packages/backend/drizzle/meta/_journal.json`, plus an integration test.
7. **Testing Principle**:
   - Follow the Testing Trophy ("Write tests. Not too many. Mostly integration."): prefer integration tests at real boundaries (tRPC router + real SQLite migrations, MCP server over `InMemoryTransport`, CLI commands, HTTP relay) over mocked unit tests. Reserve unit tests for pure, complex domain logic (tax engines, parsers, reconciliation/scheduling math, security redaction). Avoid testing private internals, exact UI copy, or TypeScript/Zod shapes already exercised by an integration flow.

---

## How to Open a PR

1. **Fork and create a focused branch** from `main`:
   ```bash
   git checkout main && git pull
   git checkout -b feat/your-change
   ```
2. **Make your changes and add tests** using strictly fictional fixtures.
   - If you're adding a connector or CSV/XLSX preset, validate it with `npx tsx packages/cli/src/cli.ts validate <file>` (or `npm run cli -- validate <file>`).
3. **Run all local verification checks**:
   ```bash
   npm run typecheck && npm test && npm -w @tuck/desktop run build
   ```
4. **Run a privacy check on your diff**:
   ```bash
   git diff main --stat
   ```
   Confirm no `.db` files, `.env` files, real financial exports, tokens, or personal screenshots are staged.
5. **Push your branch and open a Pull Request** against `main`, filling out the [PR template](.github/PULL_REQUEST_TEMPLATE.md).
6. **Wait for CI to go green** (`CI` workflow runs `typecheck`, `test`, and `@tuck/desktop` `build` on `ubuntu-latest`).

---

## Pull Request Checklist

Before opening a PR, please verify:

- [ ] `npm run typecheck` passes across all 7 workspaces
- [ ] `npm test` passes (and new behavior is covered by tests with fictional fixtures)
- [ ] `npm -w @tuck/desktop run build` succeeds (if desktop or shared/backend exports changed)
- [ ] No real financial records, tokens, credentials, or personal PDFs/XMLs are included anywhere in the diff
- [ ] If adding a connector or preset, it validates cleanly with `npm run cli -- validate <file>`
- [ ] I have read and agree to the [Contributor License Agreement](CLA.md)
