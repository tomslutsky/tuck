# Tuck local CLI

The Tuck CLI ingests versioned `tuck.batch/v1` JSON files directly into your local SQLite database (`~/Library/Application Support/Tuck/tuck.db` on macOS, or `--db <path>` / `TUCK_DB_PATH`).

## Commands

```sh
# Print the tuck.batch/v1 JSON Schema
npm run cli -- schema

# Ingest a tuck-batch.json file into local SQLite
npm run cli -- ingest ./tuck-batch.json
npm run cli -- ingest ./tuck-batch.json --db /path/to/tuck.db

# Reset a persisted local browser session (e.g. Hapoalim)
npm run cli -- --reset-session --provider hapoalim
```
