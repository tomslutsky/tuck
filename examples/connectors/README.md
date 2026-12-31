# Tuck Connector Examples

These runnable, fictional examples demonstrate how to feed data into Tuck without writing any Electron or SQLite code. Every `.json` file in this folder — plus the Node starter script — is automatically validated in CI (`packages/cli/src/cli.test.ts`).

| File | Schema | Use case |
| --- | --- | --- |
| `bank-batch.example.json` | `famfin.batch/v1` (`bank/v1`) | External bank / card / multi-currency account connector |
| `brokerage-batch.example.json` | `famfin.batch/v1` (`brokerage/v1`) | External brokerage positions, cash balances & trades |
| `market-batch.example.json` | `famfin.batch/v1` (`market/v1`) | Custom FX rates & symbol price quotes |
| `csv-preset.example.json` | `famfin.preset/v1` | Zero-code CSV/XLSX column-mapper preset for any bank or broker export |
| `node-connector-starter.mjs` | `famfin.batch/v1` (`bank/v1`) | Minimal Node.js starter script emitting a valid batch JSON |
| `python-connector-starter.py` | `famfin.batch/v1` (`bank/v1`) | Minimal zero-dependency Python 3 starter script emitting a valid batch JSON |

## Quick Test

Run from the repository root (Node 22+):

```bash
# Validate any batch or preset JSON without touching your database
npm run cli -- validate examples/connectors/bank-batch.example.json
npm run cli -- validate examples/connectors/brokerage-batch.example.json
npm run cli -- validate examples/connectors/market-batch.example.json
npm run cli -- validate examples/connectors/csv-preset.example.json

# Generate a batch from the Node or Python starter and validate it
node examples/connectors/node-connector-starter.mjs > /tmp/sample-batch.json
npm run cli -- validate /tmp/sample-batch.json

python3 examples/connectors/python-connector-starter.py > /tmp/sample-py-batch.json
npm run cli -- validate /tmp/sample-py-batch.json

# Ingest into a throwaway test database
npm run cli -- ingest /tmp/sample-batch.json --db /tmp/tuck-test.db
```

See [docs/CONNECTORS.md](../../docs/CONNECTORS.md) for the full Connector Author's Guide.
