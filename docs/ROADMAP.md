# Tuck · Roadmap

[Project status](PROJECT.md) · [Decision log](DECISIONS.md) · [Acceptance criteria](PRD.md#7-delivery-milestones-and-user-acceptance)

The sequence describes what each stage should establish. Dates are intentionally open. The current assignment list lives in [PROJECT.md](PROJECT.md#active-work).

## Two goals for discovery

Discover what Tuck should let the household do. Use those experiences to derive the technical model and architecture. The [conceptual model](CONCEPTUAL_MODEL.md) gives us financial meanings to test. A proposed design must also explain how it preserves those meanings when evidence, time or intent changes.

For each example, describe what the person sees and does, identify the distinctions the model must preserve, then state a test that any architecture must pass. If two interpretations would give the family different answers, resolve that product question before choosing a technical approach. Compare alternative designs against the same examples and carry any consequential trade-offs back into product discovery.

[First worked example · When a statement changes a saved decision](ux/ORDINARY_MONTH.md#when-a-statement-changes-a-saved-decision)

## Project phases

| Stage | State | What must be true to move on |
| --- | --- | --- |
| Product definition | V1 scope reviewed | Revisit the scope if a concrete experience exposes a gap in the PRD. |
| Product and model discovery | Active | Follow an ordinary month and a consequential decision across visits. Identify what must remain true across views, corrections, trials and incomplete evidence. |
| Technical model and architecture | [Model drafted](DOMAIN_MODEL.md) · [Options compared](ARCHITECTURE_OPTIONS.md) | Test representations against the worked examples. Clarify evidence removal and other trade-offs before choosing an approach. |
| Implementation planning | In small increments | Translate each release milestone into bounded assignments with acceptance checks, dependencies and ownership. |
| Delivery and household validation | [Local ingestion scaffold](../packages/cli/README.md) tested with fictional data. Household validation pending. | Demonstrate each milestone on its own, then validate the complete release on repeat visits. |

## Android companion · pilot scope agreed

[Android pilot requirements](../tasks/prd-android.md) · [D22](DECISIONS.md#d22--android-companion). Start with all four read-only screens on multiple Android devices with equal permissions. Verify offline parity with fictional data. Prove independent pairing and revocation, end-to-end encrypted delivery while the Mac sleeps, and all four combinations of mobile sync and cloud MCP switches. Future edits require a separate decision.

## Discovery sequence

Reuse [the return visit](ux/BRIEF.md) and [ways to begin](ux/FIRST_USE.md). Each case should test how the household works, how information changes over time, how alternatives behave and what the assistant does on its own.

1. **An ordinary visit changes an open decision.** [Follow a new card statement](ux/ORDINARY_MONTH.md#when-a-statement-changes-a-saved-decision) through spending, a periodic expense, payment timing and a saved rental trial. Explain what changed and which interpretations need confirmation.
2. **[A household review with incomplete evidence](ux/PARTNER_REVIEW.md).** Reopen the rental comparison with a salary correction, a new listing, missing card activity and a stock price change. Explain each effect separately. Test what a partner can safely see and vary.
3. **[A question about freedom to take time off](ux/TIME_OFF.md).** Begin with curiosity about why cash feels tight despite a rising balance. Work backward from a six-month break to what would need to change. Test how Tuck handles unfamiliar goals without a rental scenario.

Begin testing the domain model with the first case. Carry the same distinctions forward and revise them when another case exposes a gap. Move on from each case once the figures reconcile, unknowns are explicit, the assistant's authority is clear and competing designs could be tested against the same expected results. Use these three cases as an initial basis for comparing architectures. Add another when a consequential uncertainty remains.

These exercises leave the delivery order intact. They carry no claim of household validation or technology selection.

## V1 delivery milestones

| Milestone | Independently useful outcome | Acceptance reference |
| --- | --- | --- |
| M1 · Understand the household | Explain take-home pay, spending patterns, balances and savings from available evidence. | [US-01 and US-02](PRD.md#m1--understand-the-household-today) |
| M2 · Plan cash | Show the next constraint and what needs setting aside for predictable expenses. | [US-03](PRD.md#m2--plan-cash-and-upcoming-expenses) |
| M3 · Explore choices | Compare staying and moving, check the home plan and ask what would have to change. | [US-04 and US-05](PRD.md#m3--compare-a-move-and-a-home-plan) |
| M4 · Decide and revisit | Review together, preserve the choice and explain what changed on return. | [US-06 and US-07](PRD.md#m4--decide-together-and-return-later) |

The [release tests](PRD.md#how-to-judge-success) are targets for validation. They cover first use, a new listing, monthly review, partner understanding and trust. A working walkthrough alone cannot pass those tests.

## Connector extensibility (planned, no managed plugin host)

When households or friends need banks, brokers, or sources Tuck does not support out of the box, extend ingestion through open data contracts and declarative mapping rather than a managed stdio plugin host:

1. **Decoupled ingestion contracts & standard `tuck-batch.json` import**
   - Relax closed provider enums (`RAW_INGESTION_PROVIDERS`, `INVESTMENT_PROVIDERS`, `z.literal('israeli-bank-scrapers')`, `z.literal('masleka')`) to validated provider slug strings, and move hardcoded provider quirks (`CARD_PROVIDERS`, `overlapDays`, `futureMonths`, and Hapoalim's `movement` dedup rule) into connector/batch metadata.
   - Standardize the 5 versioned ingestion schemas in `packages/shared` (`bank/v1`, `brokerage/v1`, `equity/v1`, `pension/v1`, plus extracting `market/v1` to Zod) and export them as JSON Schemas.
   - Support importing a validated `tuck-batch.json` (via UI file drop and a `tuck ingest` CLI command) so external scripts or AI-generated parsers can feed unsupported sources without recompiling Tuck.
2. **Declarative CSV/XLSX import presets**
   - Add a built-in CSV/XLSX column-mapper backed by shareable JSON presets (mapping date, amount, description, currency, date format, etc. into `bank/v1` or `brokerage/v1`) so non-technical users can import unsupported bank/broker exports with zero code and zero executable risk.
