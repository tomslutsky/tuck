# Contributing to Tuck

Thank you for your interest in contributing to **Tuck**! Whether you want to add a new financial connector, support another Israeli payslip format, improve Hebrew RTL UX, or fix a bug — this guide will get you up and running quickly.

> **Building a new connector?** Jump straight to [docs/CONNECTORS.md](docs/CONNECTORS.md) and the runnable templates in [examples/connectors/](examples/connectors/).

---

## Local Development Setup

Requires **Node.js 22+** and **npm**.

```bash
git clone https://github.com/tomslutsky/tuck.git
cd tuck
npm install

npm run dev          # Launch Tuck desktop in dev mode
npm run typecheck    # Typecheck all 7 workspaces
npm test             # Run the full Vitest suite
npm -w @famfin/desktop run build   # Verify production renderer + Electron bundles
```

---

## Workspace Map

| Workspace | Responsibility |
| --- | --- |
| `packages/shared` | Pure Zod v4 contracts (`famfin.batch/v1`, `famfin.preset/v1`, `famfin.snapshot/v1`, `famfin.proposal/v1`), canonical categories, Israeli tax tables & engine (`src/tax/`). Zero Node/Electron dependencies. |
| `packages/backend` | Electron-free Drizzle ORM (`better-sqlite3`), migrations (`drizzle/`), stateless `defineQuery` / `defineMutation` / `defineAction` functions, payslip PDF parser, and tRPC v11 router. |
| `packages/collector` | Local Israeli bank & credit card scraper wrapper (`israeli-bank-scrapers`), Keychain secret store, and persistent browser session manager. |
| `packages/cli` | Local CLI (`famfin ingest`, `famfin validate`, `famfin schema`, `--reset-session`). |
| `packages/mcp` | Strictly read-only MCP server (`@famfin/mcp/server` has zero native DB deps). |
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

---

## Pull Request Checklist

Before opening a PR, please verify:

- [ ] `npm run typecheck` passes across all 7 workspaces
- [ ] `npm test` passes (and new behavior is covered by tests with fictional fixtures)
- [ ] `npm -w @famfin/desktop run build` succeeds (if desktop or shared/backend exports changed)
- [ ] No real financial records, tokens, credentials, or personal PDFs/XMLs are included anywhere in the diff
- [ ] If adding a connector or preset, it validates cleanly with `npx tsx packages/cli/src/cli.ts validate <file>`
