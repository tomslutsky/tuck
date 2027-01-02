# Tuck · Decision log

[Project status](PROJECT.md) · [Roadmap](ROADMAP.md) · [V1 requirements](PRD.md)

This log records durable choices and their basis. Household direction comes from Tom. Release choices reflect the reviewed PRD. Working choices guide the current exercise and can be changed by the coordinator. When a choice changes, add the replacement and link the earlier entry so its rationale survives.

## 23 December 2026 · Starting record

### D01 · One point of coordination

**Household direction.** Keep one continuing coordinator conversation. Delegate focused work and bring findings, recommendations and meaningful decisions back to Tom. This keeps the project understandable without requiring him to manage multiple conversations. [Operating agreement](PROJECT.md#how-coordination-works)

### D02 · Preserve the work across conversations

**Household direction.** The family can ask a question, inspect its evidence, manipulate a saved comparison and return weeks later. Preserve the original reasoning when the financial picture changes. A chat transcript alone left the family reconstructing decisions. [Rental workflow](HOUSEHOLD_QUESTIONS.md#1-moving-to-a-better-rental)

### D03 · Cash flow and short-term savings

**Household direction.** Help the family understand actual spending and prepare for periodic expenses. Use automatic categorization for analysis. Category limits and routine manual bookkeeping fall outside v1. Show actual cash, obligations, reserves, unassigned money and the effect on longer goals. [Cash requirements](PRD.md#4-cash-flow-and-short-term-savings)

### D04 · Records improve without starting over

**Household direction.** Useful answers can begin with estimates. Reconcile better evidence as it arrives and maintain the household's meanings, corrections and history. Direct connections are a possible evolution. The product remains useful with incomplete and mixed sources. [Evidence requirements](PRD.md#3-establish-a-household-picture-people-can-trust)

### D05 · Independent assistance with explicit authority

**Household direction.** Adapt the depth of help to the person and the decision. Challenge optimism and excessive caution. Surface risks and opportunities. Preserve privacy and distinguish facts, corrections, hypothetical trials and adopted choices. Only the household can change its plan. Financial access stays read-only. [Assistant behavior](PRD.md#6-conversation-sharing-and-continuity)

### D06 · V1 covers a complete decision across visits

**Reviewed release choice.** One primary user, Hebrew household experience and partner review. Evidence, cash planning, competing commitments, a detailed home funding target, a monthly payment check, interactive alternatives, inverse questions and revisiting a decision belong together. The four milestones are useful individually. The release includes all four. [V1 boundaries](PRD.md#8-release-boundaries-and-validation)

### D07 · Compare the experience before choosing technology

**Working choice.** Start with two independently designed ways to resume the same question. Use fictional data, Hebrew copy and reversible choices. Compare where people find the evidence, understand what changed and protect their adopted plan. Keep technology selection, code and implementation planning for later phases. [Round 1 exercise](ux/BRIEF.md)

### D08 · A financial workspace with help in context

**Working direction based on Tom's feedback.** People can inspect the household, change an assumption and resume a comparison without starting a conversation. A question can also start that same work. When evidence changes, Tuck should independently revisit relevant conclusions and bring useful findings to the place the user is already working. Keep temporary goals within their trial. Only the household adopts a plan.

Use the household overview as the provisional default for general visits and open a selected comparison directly. This starting screen remains a design hypothesis. [Return visit comparison](ux/BRIEF.md) · [First use](ux/FIRST_USE.md)

### D09 · Understanding the household is a goal in its own right

**Household direction.** People can arrive without a specific question. A useful visit can end with understanding their situation. The rental journey is one example among several. [Ways to begin](PRD.md#ways-to-begin)

**Working choice.** Explore starting from curiosity, available records or a question. These can overlap. Defer choosing a default onboarding sequence or a single measure of first value until we have seen how those visits work.

### D10 · Derive technical design from product discovery

**Project direction.** Discover what the product is and use that work to uncover the technical model and architecture. Each worked example should leave behind an experience the household can evaluate and a concrete test for future technical designs. [Discovery approach](ROADMAP.md#two-goals-for-discovery)

This extends [D07](#d07--compare-the-experience-before-choosing-technology). We can uncover design requirements while exploring the experience. Architecture and technology choices remain open.

### D11 · Test complete situations across the product

**Agreed discovery approach.** Derive a [candidate domain model](DOMAIN_MODEL.md) from an ordinary month that changes an open decision. Challenge it with partner review and time off work. Compare [technical options](ARCHITECTURE_OPTIONS.md) against the same results. The three situations connect financial events, time, alternatives and assistant behavior from the beginning. This choice concerns how we discover requirements. It leaves the architecture open.

### D12 · Expectations have a perspective

**Household direction.** A person's expectation and Tuck's independent estimate can differ even when both refer to the same period and plan. Keep them distinguishable from each other and from intentions. [Worked example](DOMAIN_MODEL.md#whose-expectation-is-it)

### D13 · Life decisions belong in a financial plan

**Household direction.** A plan can be partial and informal. It includes choices about work, family and housing. Keep plans distinct from forecasts. [Working example](DOMAIN_MODEL.md#one-choice-can-have-several-financial-effects) shows how to translate one choice into dated financial effects while preserving the household's reasons.

### D14 · Development foundation

**Project direction.** Tom chose Convex with TanStack Start, shadcn on Base UI and [TanStack Form](https://ui.shadcn.com/docs/forms/tanstack-form). Use npm and Zod for the starter. Run locally with `npm run dev`.

**Working choice.** The [Nova preset](https://ui.shadcn.com/create?preset=b5cSnHFui) pairs Mist surfaces with Indigo actions and Teal charts. Inter and Heebo support mixed numbers and Hebrew text. Keep Hebrew reading direction consistent across the page and interactive controls.

## 24 December 2026

### D15 · Web workspace with a local collection companion

**Project direction.** Tuck stays a web app. A small local CLI uses Israeli Bank Scrapers to collect financial records and sends them through an ingestion API to Convex. Keep the original financial details so Tuck can revisit how it interpreted them. Categorization, reconciliation and projections belong on the Tuck side.

**First increment.** A user initiates one collection. The companion sends account and transaction data from a successful result. Bank credentials, one-time codes, browser sessions and diagnostic output stay out of the payload. A separate ingestion credential authorizes writes. Use fictional records to verify the path locally. Defer scheduling, a persistent local queue and SQLite until a concrete need emerges.

### D16 · Monorepo structure, Electron companion and macOS Keychain

**Project direction.** Organize the repository as an npm workspaces monorepo (`apps/web`, `apps/companion`, `packages/shared`, `packages/collector`, `packages/cli`, with `convex/` at root). Build the local companion as an Electron desktop app using React, TanStack Router SPA, TanStack Query and shadcn (Base UI, Hebrew RTL) over a hardened IPC bridge (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`). Store bank credentials and `TUCK_INGEST_TOKEN` in macOS Keychain (piped via `security -i` stdin so secrets never appear in argv), and persist Hapoalim's trusted-device browser profile locally under `0700` permissions with explicit reset support.

### D17 · Metadata-only sync plan and Stage 2 reconciliation in Convex

**Project direction.** Keep the local companion stateless regarding sync history. Before collecting, it queries `GET /api/v1/sync-plan` (authenticated with `TUCK_INGEST_TOKEN`, returning only sync dates and recommended backfill vs. incremental overlap windows—never financial records). Convex remains the operational store: immutable `rawIngestionBatches` trigger asynchronous Stage 2 reconciliation (`reconcileBatch`) into `normalizedAccounts` and `normalizedTransactions`, deduplicating overlapping batches, upgrading `pending` to `completed` in place, tracking coverage dates, and keeping household annotations separate from bank-sourced facts.

## 27 December 2026

### D18 · Standalone local-first Electron app with SQLite and tRPC over IPC

**Project direction.** Supersedes [D14](#d14--development-foundation), [D15](#d15--web-workspace-with-a-local-collection-companion), [D16](#d16--monorepo-structure-electron-companion-and-macos-keychain), and [D17](#d17--metadata-only-sync-plan-and-stage-2-reconciliation-in-convex). Consolidate Tuck into a single standalone local-first Electron desktop app (`apps/desktop`) backed by a local SQLite database (`better-sqlite3` + Drizzle ORM in `packages/backend`, free of Electron imports) rather than a hosted web app + Convex + separate companion.

- **Transport & reactivity:** Expose the backend to the React renderer via tRPC v11 over sandboxed Electron IPC (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) paired with TanStack Query and live-query subscriptions for immediate UI updates after local writes and syncs.
- **Storage & privacy:** Keep all financial records, normalized accounts/transactions, investments, equity grants, FX rates, and household annotations in a local SQLite file under Electron `userData`, with bank and IBKR credentials stored in macOS Keychain—no remote backend server or cloud ingestion API key required.
- **Collection & scheduling:** Run `@tuck/collector` (Israeli bank scrapers) directly against the local backend (`localSyncTarget`), alongside scheduled BOI FX, Yahoo quote, and IBKR Flex refreshes and local Schwab EAC export imports. Retain the React, TanStack Router/Form, Zod, and shadcn on Base UI (Hebrew RTL, Nova preset) UI foundation.

---

### D19 · Monthly Cash Flow (`תזרים חודשי`) 4-layer model

- **Transaction-date real-time cash flow only:** Monthly cash flow buckets movements by transaction date in `Asia/Jerusalem` (avoiding UTC midnight month-boundary drift); forward bank/card settlement timing is handled separately by the Forward Cash Floor card rather than a billing-date toggle.
- **Clean 4-layer operating model (no fragile fixed/variable split):**
  1. **Operating monthly spending** by category with optional monthly targets or 3-month rolling average baselines; positive credit-card / spending-category refunds net against their category instead of inflating income.
  2. **Checking earmarks / sinking funds (`מעטפות בעו״ש`):** Deterministic start-of-month auto-accrual (no cron), deducted from spendable cash and released when a transaction links via `household_earmark_id`.
  3. **Below-the-line non-cashflow / one-off (`household_one_off`):** Excluded from operating cash flow and rolling baselines, surfaced separately via toggle.
  4. **Balance-sheet transfers & settlements:** Excluded from spending and shown in a collapsible transparency strip.
- **Storage:** `cashflow_settings` and `cashflow_earmarks` tables with versioned (`version: 1`) Zod-validated JSON codecs, plus `household_one_off` and `household_earmark_id` overlays on `normalized_transactions`.

## 28 December 2026

### D20 · Embedded local-agent assistant over a shared read-only MCP tool layer

**Household direction.** Make Tuck's desktop app the primary way to ask financial questions while reusing Tom's existing ChatGPT subscription (via local **Codex CLI**), keeping all tool definitions natively MCP-first so they work inside Tuck, in external desktop clients, and in a future 24/7 ChatGPT mobile relay.

- **Shared read-only MCP layer (`packages/mcp`):** Built with `@modelcontextprotocol/sdk` + Zod v4 over `packages/backend`'s `defineQuery` primitives (`get_household_overview`, `get_monthly_cashflow`, `list_accounts`, `list_earmarks`, `get_investments_and_equity`, `get_pension_overview`, `search_transactions`), with explicit currency, valuation dates, sync-freshness metadata, and `readOnlyHint: true`. Local SQLite is opened `{ readonly: true }`.
- **Phase 1 — Embedded desktop assistant + local MCP (`packages/mcp` + `apps/desktop`):** Add a Hebrew RTL assistant drawer in `apps/desktop` that passes active view context (route, selected month, filters) over sandboxed tRPC IPC to Electron main. Electron main runs a `LocalAgentDriver` (starting with **Codex CLI**, strictly sandboxed to an empty working directory with only `tuck` MCP tools enabled) and streams text + tool-call progress back to the UI. `packages/mcp` is also directly usable as a standalone local stdio MCP server.
- **Phase 2 — Durable cloud read-only snapshot relay (`apps/mcp-relay`, host deferred):** For 24/7 ChatGPT mobile access when the Mac is asleep, local Tuck remains the sole source of truth and publishes a scoped, read-only snapshot (masked account summaries, precomputed cashflow/overview/investment/pension payloads, and normalized transactions) over HTTPS to a Hono + `StreamableHTTPServerTransport` MCP server with OAuth 2.1. Credentials, raw bank payloads/blobs, full account numbers, and excluded/private records never leave the Mac. Cloud host selection is deferred until Phase 2.

## 29 December 2026

### D21 · Human-confirmed agent actions (`tuck.proposal/v1`) over read-only MCP

- **MCP remains strictly `{ readonly: true }`:** The LLM never mutates SQLite directly. Instead, `packages/mcp` exposes 7 read-only `propose_*` tools (`propose_transaction_updates`, `propose_category_rule`, `propose_cashflow_targets`, `propose_earmark_change`, `propose_settings_update`, `propose_data_sync`, `propose_equity_grant_update`) that validate targets against SQLite and emit a typed `tuck.proposal/v1` payload.
- **Explicit human confirmation & atomic Undo:** `AssistantPanel` renders an inline Confirmation Card (`AssistantProposalCard`) with checkable items and impact previews. Clicking **אישור** runs `proposals.execute` in `packages/backend` (atomic write + undo snapshot capture + persisted resolution in `assistant_messages.parts_json` with double-apply idempotency), and `proposals.undo` cleanly reverts the overlay. Works identically across both Codex and Claude Code.

## 1 January 2027

### D22 · Android companion

**Household direction.** The [first Android trial](../tasks/prd-android.md) includes בית, תזרים, תנועות and הון. Multiple paired Android devices have identical read-only access. The Mac is authoritative. Each device can be removed independently.

Mobile sync uses end-to-end encryption and works without a deployed MCP relay. Mobile sync and cloud MCP can each be turned on or off independently. They may reuse desktop calculations. The relay in D20 can still read its own filtered copy when enabled. Mobile encryption makes no confidentiality promise for that separate copy. Transport, retention and implementation details remain proposals.
