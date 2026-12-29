# FamFin local CLI

The FamFin CLI ingests versioned `famfin.batch/v1` JSON files directly into your local SQLite database (`~/Library/Application Support/FamFin/famfin.db` on macOS, or `--db <path>` / `FAMFIN_DB_PATH`).

## Commands

```sh
# Print the famfin.batch/v1 JSON Schema
npm run cli -- schema

# Ingest a famfin-batch.json file into local SQLite
npm run cli -- ingest ./famfin-batch.json
npm run cli -- ingest ./famfin-batch.json --db /path/to/famfin.db

# Reset a persisted local browser session (e.g. Hapoalim)
npm run cli -- --reset-session --provider hapoalim
```
