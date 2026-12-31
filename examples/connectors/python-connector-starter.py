#!/usr/bin/env python3
"""Minimal zero-dependency Python 3 external connector starter for Tuck (famfin.batch/v1).

Usage:
  python3 examples/connectors/python-connector-starter.py > /tmp/sample-py-batch.json
  npm run cli -- validate /tmp/sample-py-batch.json
  npm run cli -- ingest /tmp/sample-py-batch.json --db /tmp/tuck-test.db
"""

import json
from datetime import datetime, timezone

now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")

# Replace with rows fetched from your bank/broker API or parsed from a local export file.
source_rows = [
    {
        "id": "py-demo-001",
        "date": "2026-12-04",
        "description": "ACME TELECOM MONTHLY",
        "amount": -89.9,
        "currency": "ILS",
    },
    {
        "id": "py-demo-002",
        "date": "2026-12-15",
        "description": "LOCAL MARKET",
        "amount": -245.5,
        "currency": "ILS",
    },
]

batch = {
    "schema": "famfin.batch/v1",
    "kind": "bank/v1",
    "payload": {
        "batchId": f"python-starter-{now_iso[:10]}",
        "source": {
            "collector": "python-connector-starter",
            "collectorVersion": "0.1.0",
            "provider": "starter-bank",
            "mode": "fixture",
        },
        "coverage": {
            "startDate": "2026-12-01",
            "scrapedAt": now_iso,
            "combineInstallments": False,
        },
        "accounts": [
            {
                "accountNumber": "0001",
                "currency": "ILS",
                "accountKind": "bank",
                "balance": 12450.0,
                "balanceDate": "2026-12-31",
                "dedupStrategy": "reference",
                "txns": [
                    {
                        "type": "normal",
                        "identifier": row["id"],
                        "date": row["date"],
                        "processedDate": row["date"],
                        "originalAmount": row["amount"],
                        "originalCurrency": row["currency"],
                        "chargedAmount": row["amount"],
                        "chargedCurrency": row["currency"],
                        "description": row["description"],
                        "status": "completed",
                    }
                    for row in source_rows
                ],
            }
        ],
    },
}

print(json.dumps(batch, indent=2, ensure_ascii=False))
