# Tuck (Tuck) · Project status

**2 January 2027 · Tuck `v0.2.0` · Local-first Electron architecture (SQLite + Drizzle + stateless query/mutation/action backend + tRPC IPC)**

[Domain model](DOMAIN_MODEL.md) · [Architecture options](ARCHITECTURE_OPTIONS.md) · [Decisions](DECISIONS.md) · [Roadmap](ROADMAP.md) · [V1 requirements](PRD.md)

## Where we are

Tuck is a standalone, local-first Electron desktop application (`apps/desktop`) backed by an Electron-independent TypeScript backend (`packages/backend`) using native SQLite (`better-sqlite3`), Drizzle ORM with programmatic migrations, integer minor units for monetary amounts, content-addressed local blob storage, macOS Keychain secret storage, stateless `defineQuery` / `defineMutation` / `defineAction` primitives composed by tRPC v11 orchestrator endpoints over sandboxed Electron IPC, and a single global DB revision stream invalidating TanStack Query. The authoritative database, bank credentials, IBKR Flex tokens and browser sessions stay on the computer. When enabled, the MCP relay receives a filtered financial snapshot that it can read.

**Working direction** — [A financial workspace with help in context](DECISIONS.md#d08--a-financial-workspace-with-help-in-context). The household can work directly or through conversation. The assistant notices consequential changes and brings them into the relevant comparison. The default opening screen is provisional.

**Current focus** — Unified local-first desktop workspace (`apps/desktop`) + Electron-free local backend (`packages/backend`) + local bank collector (`packages/collector`). The desktop app combines the Hebrew RTL shadcn `Sidebar`, dark/light/system theme toggle, Overview homepage (`/` with unified ILS Net Worth via Bank of Israel daily FX rates), keyset-paginated `@tanstack/react-table` ledger (`/transactions`) with Layers 1–3 categorization & merchant rules (`/rules`), grouped accounts (`/accounts`), IBKR Flex + Schwab Equity Award Center views (`/investments`, `/equity`), unified Sources & Sync (`/sources` with direct local Israeli bank scraping + Hapoalim persistent `0700` trusted-device profile), and daily background scheduling with missed-gap catch-up (`/settings`).

## Active work

| Work | Owner | State | Completion check |
| --- | --- | --- | --- |
| Android companion | Tom and coordinator | **On hold** as of 2 January 2027 on `feat/android-companion`. [Android client](../apps/mobile/README.md), Mac publisher and [independent sync Worker](../apps/mobile-sync/README.md) | The pilot includes encrypted sync, transaction classification and income forecasting. Resume with hardware checks for RTL, authentication and offline recovery. The Worker is deployed. |
| Desktop migration | Coordinator | Electron and SQLite | Run the desktop build and verify local storage, account links and reconciliation. |
| Bank and card ingestion | Coordinator | Live imports checked locally | Preserve separate movements with repeated bank references. Verify completeness against statements before treating totals as reliable. |
| First month review & Monthly Cash Flow | Tom and coordinator | V1 implemented (`ed07f4d`) | Live `/cashflow` (`תזרים חודשי`) with 4-layer model (operating spending, checking earmarks, one-offs, transfers/settlements), `Asia/Jerusalem` bucketing, refund netting, and ledger drill-down. |
| Ordinary month and an open choice | Coordinator | [Worked example](ux/ORDINARY_MONTH.md#when-a-statement-changes-a-saved-decision) | Separate the reserve breach in a trial from the adopted plan. |
| Private and shared comparisons | Coordinator | [Worked example](ux/PARTNER_REVIEW.md) | Vary private pay without changing shared answers or suggestions. |
| Six months off work | Coordinator | [Worked example](ux/TIME_OFF.md) | Verify the limiting date and the minimum recurring income. |
| Model and architecture | Coordinator | [Options compared](ARCHITECTURE_OPTIONS.md) | Preserve original conclusions, explain corrections and constrain the audience of every result. |
| Evidence removal | Tom and coordinator | Open | Clarify how removing a source affects derived facts and saved work. |
| Connector extensibility | Coordinator | Implemented ([Roadmap](ROADMAP.md#connector-extensibility-planned-no-managed-plugin-host)) | Versioned `tuck.batch/v1` contracts (`bank/v1`..`market/v1`), JSON Schema export, `sync.ingestBatch`, `tuck ingest` / `tuck schema` CLI, and desktop `tuck-batch.json` + CSV/Excel preset mapper UI. |
| Agent & MCP integration | Tom and coordinator | Phase 1 + Human-Confirmed Actions + Phase 2 Relay implemented ([D20](DECISIONS.md#d20--embedded-local-agent-assistant-over-a-shared-read-only-mcp-tool-layer), [D21](DECISIONS.md#d21--human-confirmed-agent-actions-tuckproposalv1-over-read-only-mcp)) | Read-only `packages/mcp` server (10 read tools + 7 `propose_*` tools), **Codex** + **Claude Code** local drivers, inline Confirmation Cards with atomic Execute & Undo, plus Phase 2 `apps/mcp-relay` (Hono + OAuth 2.1 PKCE + `tuck.snapshot/v1`) and desktop Keychain-backed Snapshot Publisher in `/settings`. |
| Scenarios & tax-aware wealth | Tom and coordinator | Implemented (`c17bbf9`, `f6369dc`) | Net-of-tax wealth estimates (`wealthTax.ts`), saved Baseline-vs-Trial scenarios (`projections.ts`, `ScenariosView.tsx`), and MCP scenario comparison tools. |
| Return-visit diff (`מה השתנה?`) | Coordinator | Implemented | `visit_snapshots` baseline table, deterministic noise-filtered diff engine (`visitDiff.ts`), and calm dismissible heads-up strip on Overview. |
| Friend-ready, Tuck rebrand & macOS OTA | Coordinator | Shipped (`v0.2.0`) | Rebranded UI to **Tuck**, unsigned macOS `arm64` `.dmg` + 1-click SHA-256-verified in-app OTA updater (`scripts/release-mac.mjs`), first-class multi-login `provider_connections` (migration `0011`), bank-vs-card Setup Health Check dialog, Subscriptions & Fixed Bills (`/recurring`) with SQLite overrides (migration `0012`) & cancel helper, Category Budget pace alerts on Overview & `/cashflow`, Smart Monthly Review dialog, and Cloudflare Workers mobile MCP relay. |

Earlier work includes the [two opening experiences](ux/BRIEF.md), [ways to begin](ux/FIRST_USE.md) and the [working direction](DECISIONS.md#d08--a-financial-workspace-with-help-in-context). The walkthroughs exercise behavior before visual design. They cannot establish that the product meets its usability targets.

## How coordination works

[Tuck · Project coordinator](t3-thread://v2/3beb2fd9-e7e1-4715-97fb-21d91741fb7b/6532046e-4c1b-4219-aade-471f4108d6f9) is the single place for direction, decisions and consolidated progress. Tom can give feedback here without briefing specialists or tracking their conversations.

- **Tom** decides consequential questions about product direction, family priorities, privacy, scope and irreversible trade-offs. The coordinator presents a recommendation, the strongest alternative and the consequence of each.
- **The coordinator** handles routine, reversible choices, assigns bounded work, reconciles conflicting proposals and checks the result against the PRD. A useful assignment names the question, evidence, constraints, deliverable, owner and acceptance test.
- **Specialists** return their work, evidence and unresolved issues to the coordinator. Independent proposals use the same scenario. Shared project documents remain under coordinator ownership.
- **At handoff or a material change**, update this page with the current state, the work still open and who acts next. Record lasting choices in [DECISIONS.md](DECISIONS.md) and changes to sequence in [ROADMAP.md](ROADMAP.md). Keep the PRD as the source for release behavior. State clearly when a proposal is awaiting a decision.
- **When resuming**, read this page first, then the relevant decision and deliverable. Reuse established answers. Reopen a question only if the evidence or priorities changed.

## Product references

| Document | Use it for |
| --- | --- |
| [PRODUCT.md](PRODUCT.md) | Enduring purpose, financial rules and household boundaries |
| [CONCEPTUAL_MODEL.md](CONCEPTUAL_MODEL.md) | How people, money, time, uncertainty and decisions relate |
| [HOUSEHOLD_QUESTIONS.md](HOUSEHOLD_QUESTIONS.md) | Real investigations and examples of the assistance the household wants |
| [PRD.md](PRD.md) | Scope, milestones, acceptance examples and deferred work |
