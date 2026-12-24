# FamFin local companion

The companion runs [Israeli Bank Scrapers](https://github.com/eshaham/israeli-bank-scrapers) on your computer for one provider at a time. It sends a successful collection to `POST /api/v1/raw-ingestions`. Convex stores the batch, account snapshots, transactions and future debits. The web app has no reader for these records yet.

## Try it with fictional data

Use Node 24 and run commands from the repository root. The scraper requires Node 22.22.2 or newer. The first two commands work without a running server or any credentials.

```sh
npm run cli -- --list-providers
npm run cli -- --fixture --dry-run
```

Once local Convex is running and configured, run this command twice. Expect `ingested` and then `duplicate`, with the same receipt and two accounts containing four transactions.

```sh
npm run cli -- --fixture --start-date 2026-11-24 --batch-id fixture-demo-001
```

## Set up a fresh local checkout

Run `npm ci` and `npm run dev`. In another terminal, check that the selected Convex deployment is local and that `VITE_CONVEX_SITE_URL` in the root `.env.local` matches the site URL below. Skip setup if the companion already has a token. These commands generate a new write credential for a fresh local deployment.

```sh
(
  set -euC
  umask 077
  token=$(openssl rand -hex 32)
  printf 'FAMFIN_INGEST_TOKEN=%s\nFAMFIN_INGEST_URL=http://127.0.0.1:3211/api/v1/raw-ingestions\n' "$token" > packages/cli/.env.local
  printf %s "$token" | npx convex env set FAMFIN_INGEST_TOKEN
)
```

The CLI loads its own ignored `packages/cli/.env.local`. Keep the write token out of `VITE_*`, source control and command arguments. The matching Convex deployment variable is server-only. Without it, the endpoint returns HTTP 503. Only use a deployment dedicated to one household. Anyone with this token can submit records.

## Bank Hapoalim with SMS verification

```sh
npm run cli -- --provider hapoalim --manual-login --dry-run
```

A temporary browser opens. Check that you are on `https://login.bankhapoalim.co.il`, sign in and enter any new verification code directly on the bank page. Leave the account homepage open. The CLI allows three minutes to reach it, then collects and closes the window. It skips the terminal credential prompts and ignores bank credential environment variables. A dry run prints counts and skips the upload. Closing the window cancels sign-in.

## Collect from one provider

```sh
npm run cli -- --provider hapoalim --start-date 2026-11-24 --dry-run
```

**Without `--fixture`, even a dry run contacts the provider.** The CLI prompts for login fields with echo disabled. Omit `--dry-run` to upload the financial records. Check the destination first. Account numbers, balances, descriptions and memos can identify you. Never enter bank credentials as command arguments. For unattended input, `--list-providers` lists optional shell variables. Avoid saving login details in files. One Zero requires an interactive OTP or an existing long-term token.

- The start date defaults to 30 days ago. `--future-months N` requests up to 24 future months where supported. These are collection requests. Providers may return partial history.
- The companion preserves separate installments, pending status, original and charged amounts and currencies. It drops cookies, login fields, error objects, unknown fields and provider debug objects such as `rawTransaction`. It skips categorization, matching and local persistence.
- Uploads require HTTPS except on loopback. The CLI refuses redirects. The API rejects unknown fields and batches above 4 MiB, 100 accounts, 5,000 transactions or 500 future debits.
- Each run generates a new batch ID by default. To retry, supply the same `--batch-id` and options, including an explicit start date. The CLI collects again. Identical financial data and collection options keep the first receipt even if the collection timestamp changes. Changed data under the same ID returns HTTP 409. Separate batches may contain overlapping transactions.
