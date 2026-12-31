# Building Connectors for Tuck

Tuck is designed around **open, versioned data contracts** rather than a heavyweight managed plugin host. You can bring any bank, credit card, brokerage, equity plan, pension fund, market feed, or payslip format into Tuck using one of **four tiers** — choose the lightest one that fits your source.

---

## Choose Your Tier

| Tier | Best for | Code required? | Where it lives |
| --- | --- | --- | --- |
| **1. CSV / XLSX Preset** (`famfin.preset/v1`) | Any bank or broker with CSV/Excel export (e.g. Meitav Trade, Excellence, Wise, Revolut) | **None** (declarative JSON) | Load inside Tuck Desktop (`מקורות וסנכרון → ייבוא קובץ → CSV / Excel / JSON`), or share in `examples/connectors/` |
| **2. External Connector** (`famfin.batch/v1`) | Custom APIs, scrapers, or scripts in **any language** (Node, Python, Go, Rust) | Standalone script | Your own repo or `examples/connectors/`; ingested via `famfin ingest` or drag-and-drop |
| **3. Built-in Bank / Card Scraper** | New Israeli bank/card supported by `israeli-bank-scrapers` or custom local browser scraper | TypeScript PR | `packages/shared`, `packages/collector`, `apps/desktop` |
| **4. Built-in File Importer / Payslip Vendor** | Complex formats (brokerage XLSX/XML, pension XML, Israeli payslip PDF vendor) | TypeScript PR | `packages/backend` (with synthetic unit test fixtures) |

---

## Tier 1: Zero-Code CSV / XLSX Preset (`famfin.preset/v1`)

If your bank or broker exports CSV or Excel files, you don't need to write a single line of code. Define a `famfin.preset/v1` JSON mapping its columns:

- Full schema: [packages/shared/src/importPreset.ts](../packages/shared/src/importPreset.ts)
- Working example: [examples/connectors/csv-preset.example.json](../examples/connectors/csv-preset.example.json)

Key fields:
- `target`: `'bank/v1'` or `'brokerage/v1'`
- `provider`: any lowercase slug matching `^[a-z0-9][a-z0-9_-]{1,39}$` (e.g. `meitav-trade`, `wise`)
- `amountMode`: `'signed'` (negative = expense), `'invert_sign'`, or `'debit_credit'` (separate debit/credit columns)
- `dedupStrategy`: `'reference'` (use bank reference/ID) or `'movement'` (safe when a bank repeats reference numbers across separate movements)

Validate your preset without touching your database (any `.json` file added to `examples/connectors/` is also validated automatically in CI):

```bash
npm run cli -- validate my-bank.preset.json
```

To test a preset in Tuck Desktop:
1. Open **מקורות וסנכרון → ייבוא קובץ → CSV / Excel / JSON** (stay on the **CSV / Excel** tab).
2. Drop your `.csv` / `.tsv` / `.xlsx` statement file first.
3. Expand **תבנית מיפוי → טעינת תבנית JSON** and select your `.preset.json` file.

---

## Tier 2: External Connector (`famfin.batch/v1`)

Any script in any language can emit a `famfin.batch/v1` JSON file and ingest it into Tuck via CLI or drag-and-drop (`מקורות וסנכרון → ייבוא קובץ`).

### Supported Batch Kinds

| `kind` | Payload contract | What it populates |
| --- | --- | --- |
| `bank/v1` | `rawIngestionPayloadSchema` | Bank accounts, credit cards, balances, transactions, installments, upcoming card debits |
| `brokerage/v1` | `brokerageIngestionPayloadSchema` | Brokerage accounts, cash balances, positions, trades/dividends/transfers |
| `equity/v1` | `equityIngestionPayloadSchema` | Employer RSU/option grants, vesting tranches, Section 102 dates |
| `pension/v1` | `maslekaIngestionPayloadSchema` | Pension, provident (גמל), and hishtalmut accounts & fees |
| `market/v1` | `marketIngestionPayloadSchema` | FX rates (`fromCurrency` → `toCurrency`) and symbol price quotes |

Export the live JSON Schema for IDE autocomplete or Python/Go/Rust codegen:

```bash
npm run cli -- schema > famfin-batch.schema.json
```

### Idempotency & Data Contract Rules

1. **Signed amounts**: Outflows/expenses are **negative** (`-48.50`), inflows/income are **positive** (`1200.00`).
2. **ISO dates**: Use `YYYY-MM-DD` (or ISO-8601 datetime with timezone).
3. **Stable `identifier`**: Provide a stable per-transaction `identifier` from your source whenever available so re-running your connector is 100% idempotent (`unchanged` instead of duplicates).
4. **Custom provider slugs**: You do **not** need a core PR to use a new `provider` slug in `bank/v1`, `brokerage/v1`, or `market/v1` — any valid slug (`a-z`, `0-9`, `-`, `_`) is accepted automatically.
5. **Validate before ingesting**:

```bash
# Run the Node or Python starter script
node examples/connectors/node-connector-starter.mjs > /tmp/sample-batch.json
# or: python3 examples/connectors/python-connector-starter.py > /tmp/sample-batch.json

# Validate against Tuck's Zod schema (zero DB side effects)
npm run cli -- validate /tmp/sample-batch.json

# Ingest into a test SQLite DB (or omit --db to target your default Tuck DB)
npm run cli -- ingest /tmp/sample-batch.json --db /tmp/tuck-test.db
```

---

## Tier 3: Adding a Built-in Bank / Card Scraper

To add a first-class built-in bank or credit card provider (e.g. a newly supported `israeli-bank-scrapers` company):

1. **`packages/shared/src/rawIngestion.ts`** — Add the provider ID to `RAW_INGESTION_PROVIDERS` (and update `resolveDedupStrategy` if the bank reuses reference numbers across separate movements).
2. **`packages/shared/src/syncPlan.ts`** — If the provider is a credit card issuer, add it to `CARD_PROVIDERS` (this drives future-debit scraping, cashflow card settlement reconciliation, and `isCardProvider`).
3. **`packages/collector/src/collector.ts`** — Verify `israeli-bank-scrapers`' `SCRAPERS[id]` exposes the company ID (`name` and `loginFields` are auto-discovered from `SCRAPERS[id]`; add any provider-specific overrides if needed).
4. **`apps/desktop/src/lib/format.ts`** & **`apps/desktop/src/lib/providers.ts`** — Add the Hebrew display name (`PROVIDER_HEBREW_NAMES`) and any new login field labels (`LOGIN_FIELD_META`) in `format.ts`, and register card/club providers (`CARD_PROVIDERS` / `CLUB_PROVIDERS`) in `providers.ts`.
5. **Tests (`packages/collector/src/collector.test.ts` + `packages/backend/src/batchIngest.test.ts` / `packages/backend/src/cardReconciliation.test.ts`)** — Add a fictional fixture verifying ingestion, deduplication, and balance updates. Never commit real scraped output.

---

## Tier 4: Adding a Built-in Payslip Vendor or File Importer

### Israeli Payslip PDF Vendors (`packages/backend/src/payslipParser.ts`)
Tuck parses Israeli payslip PDFs **100% locally in memory** (via `unpdf`, never saving the PDF to disk or SQLite) and handles visual-order RTL Hebrew reversal (`reverseHebrewPhrases` & `reverseHebrewWords`).

To add support for another Israeli payroll vendor (beyond **Hilan**, **Malam**, **Synel**, and **Michpal**):
1. Add the vendor slug to `PayslipVendor` and `detectVendor()` in [packages/backend/src/payslipParser.ts](../packages/backend/src/payslipParser.ts).
2. Add any vendor-specific label regexes to the extraction patterns.
3. Add a **synthetic** (100% fictional) text fixture — including visual-order RTL Hebrew if applicable — in [packages/backend/src/payslipParser.test.ts](../packages/backend/src/payslipParser.test.ts).
4. Run `npx vitest run packages/backend/src/payslipParser.test.ts`.

---

## Need Help or Want to Propose a Connector?

Open a **New Connector Request** issue using the repository issue template — include sample anonymized headers/format (never real personal data!) and whether you'd like to collaborate on a PR.
