# Tuck mobile sync

A standalone fetch Worker routes each device ID to one SQLite-backed Durable Object. The Mac encrypts and authenticates snapshots and Android verifies them. The Worker sees ciphertext, size, timing, pairing public keys and token hashes. It has no MCP bindings or decryption keys.

## Local verification

From the repository root run `npm run typecheck -w @tuck/mobile-sync` and `npm test -w @tuck/mobile-sync`. Tests use Node 22's Web APIs and real in-memory SQLite with a local adapter for Durable Object transactions. They do not exercise Cloudflare runtime limits.

## Test deployment

After the native pairing and security review gates in the Android PRD, use a separate Cloudflare test account or Worker name with fictional exports. From this directory, authenticate Wrangler and run:

```sh
npx wrangler login
npx wrangler secret put MOBILE_ADMIN_TOKEN
npx wrangler deploy
```

Enter a unique high-entropy secret at the prompt and provision the same value in the Mac Keychain. Keep it out of shell arguments, source, Android and MCP. The v1 migration creates the SQLite class on first deployment. Keep the binding, class and existing migration stable across upgrades so device state and revocation tombstones survive. No bucket is required.

Configure clients with the HTTPS origin without a trailing slash. Disable HTTP at the edge where possible. Never send tokens over HTTP, in URLs or in diagnostics. Keep request body and authorization header logging disabled. Apply edge rate limits to public claim and snapshot routes before pilot use.

Verify two fictional devices on the deployed runtime, including concurrent claims, maximum-size uploads, conditional GET, interrupted downloads, independent pause and revocation. Check storage and logs for accidental disclosure and measure runtime CPU and storage costs before live use.

## Lifecycle

- Use a fresh lowercase 32-hex ID per invitation. Expired IDs cannot be reused. Delete abandoned invitations to clear pending state. Approval enables delivery.
- Pause blocks reads and writes and preserves the last snapshot. Resume makes it available again. Publish a fresh higher sequence on resume.
- A publication stages ciphertext chunks under a random version. One synchronous transaction checks the sequence and switches versions. A replaced, paused or revoked download may terminate midstream. Clients should discard incomplete responses and retain their last verified cache.
- DELETE clears live data and retains a permanent tombstone, even for an unknown ID. It cannot erase downloaded copies or provider backups. Never restore an old database over newer revocations.
