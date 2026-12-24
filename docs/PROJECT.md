# FamFin · Project status

**24 December 2026 · Monorepo, Electron companion and Stage 2 reconciliation**

[Domain model](DOMAIN_MODEL.md) · [Architecture options](ARCHITECTURE_OPTIONS.md) · [Decisions](DECISIONS.md) · [Roadmap](ROADMAP.md) · [V1 requirements](PRD.md)

## Where we are

The [reviewed v1 scope](PRD.md#8-release-boundaries-and-validation) has a candidate domain model and two options for keeping history. Both have been compared on paper against three fictional situations. The household has yet to try them. The app now runs locally with TanStack Start and Convex. The web UI still displays sample numbers. The [local CLI](../packages/cli/README.md) can send financial records to a write-only Convex endpoint. A live import with manual bank sign-in succeeded on the local deployment. The stored counts and links between transactions and account snapshots matched the import receipt. How to reconcile successive imports and preserve financial history remains open.

**Working direction** — [A financial workspace with help in context](DECISIONS.md#d08--a-financial-workspace-with-help-in-context). The household can work directly or through conversation. The assistant notices consequential changes and brings them into the relevant comparison. The default opening screen is provisional.

**Current focus** — [Monorepo, Electron companion and Keychain](DECISIONS.md#d16--monorepo-structure-electron-companion-and-macos-keychain) and [Sync plan and Stage 2 reconciliation](DECISIONS.md#d17--metadata-only-sync-plan-and-stage-2-reconciliation-in-convex). The repository now runs as an npm workspaces monorepo (`apps/web`, `apps/companion`, `packages/shared`, `packages/collector`, `packages/cli`, `convex/`). Convex exposes `GET /api/v1/sync-plan` (metadata-only) and automatically reconciles raw batches into deduplicated `normalizedAccounts` and `normalizedTransactions`. The Electron companion (`npm run dev:companion`) provides a Hebrew RTL TanStack Router SPA over macOS Keychain storage and a persistent `0700` Hapoalim browser profile. Raw financial records belong in Convex. Bank login information and browser sessions stay on the device.

## Active work

| Work | Owner | State | Completion check |
| --- | --- | --- | --- |
| CLI and ingestion API | Neon | [Scaffold complete](../packages/cli/README.md) | Upload a fictional collection without a bank login. Preserve original financial details. |
| Monorepo, Electron companion & Keychain | Coordinator + subagents | Verified locally (53/53 tests, web & companion builds pass) | Launch `npm run dev:companion`, save ingest config in Keychain, run fixture dry-run and test Hapoalim persistent profile live. |
| Sync plan & Stage 2 reconciliation | Coordinator + subagents | Verified locally (19/19 Convex tests pass) | Reconcile overlapping backfill + incremental batches, upgrade `pending` → `completed`, preserve household overlays, and return metadata-only sync plans. |
| Ingestion verification | Coordinator | Verified locally with fictional records | Check that unauthorized and malformed requests store nothing, retries are safe and the web app still builds. |
| Live collection | Coordinator | Live import verified locally | [Manual sign-in](../packages/cli/README.md#bank-hapoalim-with-sms-verification) works through collection and storage. Comparing the import against a bank statement remains open. |
| Ordinary month and an open choice | Coordinator | [Worked example](ux/ORDINARY_MONTH.md#when-a-statement-changes-a-saved-decision) | Separate the reserve breach in a trial from the adopted plan. |
| Private and shared comparisons | Coordinator | [Worked example](ux/PARTNER_REVIEW.md) | Vary private pay without changing shared answers or suggestions. |
| Six months off work | Coordinator | [Worked example](ux/TIME_OFF.md) | Verify the limiting date and the minimum recurring income. |
| Model and architecture | Coordinator | [Options compared](ARCHITECTURE_OPTIONS.md) | Preserve original conclusions, explain corrections and constrain the audience of every result. |
| Evidence removal | Tom and coordinator | Open | Clarify how removing a source affects derived facts and saved work. |

Earlier work includes the [two opening experiences](ux/BRIEF.md), [ways to begin](ux/FIRST_USE.md) and the [working direction](DECISIONS.md#d08--a-financial-workspace-with-help-in-context). The walkthroughs exercise behavior before visual design. They cannot establish that the product meets its usability targets.

## How coordination works

[FamFin · Project coordinator](t3-thread://v2/3beb2fd9-e7e1-4715-97fb-21d91741fb7b/6532046e-4c1b-4219-aade-471f4108d6f9) is the single place for direction, decisions and consolidated progress. Tom can give feedback here without briefing specialists or tracking their conversations.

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
