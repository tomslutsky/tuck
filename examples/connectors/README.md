# Tuck Connector Examples

These runnable, fictional examples demonstrate how to feed data into Tuck without writing any Electron or SQLite code. Every JSON file in this folder is validated automatically in CI against Tuck's Zod schemas.

| File | Schema | Use case |
| --- | --- | --- |
| `bank-batch.example.json` | `famfin.batch/v1` (`bank/v1`) | External bank / card / multi-currency account connector |
| `market-batch.example.json` | `famfin.batch/v1` (`market/v1`) | Custom FX rates & symbol price quotes |
| `csv-preset.example.json` | `famfin.preset/v1` | Zero-code CSV/XLSX column-mapper preset for any bank or broker export |
| `node-connector-starter.mjs` | `famfin.batch/v1` (`bank/v1`) | Minimal Node.js starter script emitting a valid batch JSON |

## Quick Test

```bash
# Validate any batch or preset JSON without touching your database
npx tsx packages/cli/src/cli.ts validate examples/connectors/bank-batch.example.json
npx tsx packages/cli/src/cli.ts validate examples/connectors/market-batch.example.json
npx tsx packages/cli/src/cli.ts validate examples/connectors/csv-preset.example.json

# Generate a batch from the Node starter and validate it
node examples/connectors/node-connector-starter.mjs > /tmp/sample-batch.json
npx tsx packages/cli/src/cli.ts validate /tmp/sample-batch.json

# Ingest into a throwaway test database
npx tsx packages/cli/src/cli.ts ingest /tmp/sample-batch.json --db /tmp/tuck-test.db
```

*(You can also use `npm run cli -- <command>` from the repository root as a shorthand for `npx tsx packages/cli/src/cli.ts <command>`.)*

See [docs/CONNECTORS.md](../../docs/CONNECTORS.md) for the full Connector Author's Guide.
