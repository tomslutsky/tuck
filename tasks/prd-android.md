# Tuck on Android · First release requirements

1 January 2027 · Scope agreed · implementation proposed · [Project](../docs/PROJECT.md) · [Household requirements](../docs/PRD.md) · [MCP decision](../docs/DECISIONS.md#d20--embedded-local-agent-assistant-over-a-shared-read-only-mcp-tool-layer)

## What the phone should do

While away from home, I want to check this month's spending and find a charge even if the Mac is asleep. I need to know how current the answer is. The Mac still collects, reconciles and computes. Android reads the last verified copy. Only the Mac and paired Android devices should be able to read the mobile data.

[D22](../docs/DECISIONS.md#d22--android-companion) sets the pilot scope. One Mac serves multiple Android devices with identical read-only access to all four screens in Hebrew RTL. Each device has its own identity, key, local cache and revocation control. Pairing grants access to the entire mobile view, including wealth. Show that scope before confirmation.

## Two independent services

Desktop settings expose separate switches for **סנכרון למובייל** and **MCP בענן**. Preserve existing MCP settings during installation and leave mobile off until explicitly enabled. The local desktop assistant is unaffected.

| Mobile | Cloud MCP | Expected behavior after confirmed change |
| --- | --- | --- |
| Off | Off | Neither service publishes or serves financial data. Local desktop and previously downloaded offline copies remain usable. |
| On | Off | Android devices receive end-to-end encrypted exports even if no MCP relay is deployed. |
| Off | On | MCP serves its filtered snapshot. No new mobile downloads or uploads. |
| On | On | Independent publications, credentials, failure handling and status. MCP can read the fields shared with it, including fields also present in mobile. |

**Proposed off behavior.** Stop local publication immediately, cancel queued uploads, and block remote reads and writes for that channel until re-enabled. Show pending status when the remote change cannot be confirmed and retry after reconnect. Keep pairings across a pause. Re-enable with a fresh publication. Revoking a particular device is permanent for that pairing. Neither control can erase copies already delivered.

The current [publisher](../apps/desktop/electron/relayPublisher.ts) has an automatic publication preference. Turning that off alone leaves the last snapshot accessible through the [MCP service](../apps/mcp-relay/src/app.ts). Enforcing the proposed cloud switch requires a relay change. Ship mobile independently and label any existing pause-only control accurately until remote enforcement is available.

## First use and a repeat visit

On the Mac, open Settings → Mobile, review what leaves the computer, and scan a short-lived QR with the phone. Confirm the intended device on the Mac. Show “ממתין לעדכון ראשון” until a verified copy arrives. Repeat with a fresh invitation for each additional device. After local unlock, open **בית**. All four tabs are present from the first trial and read the same verified export. Keep refresh, coverage and disconnect controls in a small secondary view.

Fictional example — at a shop on 8 January, the phone shows ₪4,200 in ordinary January spending and ₪600 in one-offs. A tap on transactions finds a ₪120 refund at “חנות לדוגמה”. The phone downloaded the file today, the Mac exported it yesterday and one card has data only through 5 January. Opening that card shows the cutoff. A missing charge on 6 January is inconclusive. Refresh checks for a new export and never claims to have contacted the bank.

## Goals and acceptance stories

### US-00 · בית · See what needs attention

As a reader, I want to see what changed and which information might be stale.

- [ ] Show this month’s operating total, dated upcoming card debits when available and source gaps. A tap opens the relevant month or filtered transactions.
- [ ] On first use show the dated summary. On later visits compare compatible verified copies on that device and surface meaningful changes with their comparison dates. Opening one device never marks another device’s changes as seen.

### US-01 · תזרים · Check the month offline

As the owner, I want to understand spending at a glance so I can leave my laptop at home.

- [ ] On a cold start in airplane mode, unlock and see the last covered month, actual income, operating spending, one-offs and source coverage. Keep refunds and transfers consistent with desktop.
- [ ] When the calendar rolls over in Jerusalem, label the previous month by name. Never fill an uncovered new month with zeros. Distinguish a monthly estimate from cash available today.

### US-02 · תנועות · Find a charge

As the owner, I want to search the copy on my phone so I can check a payment without contacting a bank.

- [ ] Search a redacted description, filter by month and category, inspect amount, currency, installment and pending status. Preserve filters when returning from details.
- [ ] Show the available date range and partial coverage alongside empty results. At the row limit, report possible truncation unless the producer proves completeness. Never derive monthly totals from these rows.

### US-02a · הון · Understand the total

As a reader, I want to see which accounts, investments and pensions contribute to net worth and how current their values are.

- [ ] Show the desktop ILS total, masked account breakdown, investments and pensions with accessible and restricted amounts distinguished. Retain original currencies, conversion dates and coverage caveats.
- [ ] Verify mixed valuation dates, missing exchange rates and a missing provider against the desktop fixture. Never count a holding twice or silently turn missing values into zero.

### US-03 · Pair multiple devices

As the Mac owner, I want to approve each device individually and see the paired devices in Settings.

- [ ] Pair with MCP disabled. Reject an expired, reused or cancelled invitation. A scan alone never grants access. Show a retry path for interrupted pairing.
- [ ] Confirm the matching device on the Mac, then show the last successful publication and last verified download on the respective devices. A first download failure keeps the phone in setup.
- [ ] Pair A and B with distinct invitations. Verify identical access and values on all four tabs for the same export. List each device by label, pairing date and last successful upload. A’s download credential cannot read B’s object or publish data.

### US-04 · Refresh safely

As the owner, I want a new copy when available without losing a working one.

- [ ] Publish after pairing, successful sync and relevant local edits, with a manual publish button. A changed category reaches the phone without a new bank import.
- [ ] Show cached data immediately after unlock, check on foreground entry and pull to refresh. With the Mac asleep, retrieve an already uploaded update. A failed refresh leaves the old copy visible with its date and a retry action.
- [ ] Let B miss two updates. A continues to refresh. B catches up directly to the latest export without disturbing A. Report lag separately per device.

### US-05 · Replace a lost phone

As the owner, I want to stop future access from the Mac and pair a replacement.

- [ ] Revoke download access, stop publication to that pairing, remove its cloud object when reachable and create fresh keys for the replacement. Explain any pending remote cleanup while offline.
- [ ] Verify that the old phone cannot decrypt the next export even if given the new file. Explain that revocation cannot erase previously downloaded data. Local disconnect clears local keys and cache.
- [ ] Revoke A while an upload is pending. The retry cannot restore A’s access. B receives the next export without re-pairing.

### US-06 · Control each service separately

As the Mac owner, I want to decide which remote services receive financial data.

- [ ] Exercise all four states above and transitions in both directions. Disabling one service leaves the other’s settings, credentials and publication schedule intact.
- [ ] Test a failed remote disable, retry after restart, a previously authorized read after confirmed disable and re-enable. Simulate an outage of each service while the other publishes successfully.

For every story run workspace typechecks and relevant integration tests. Verify Hebrew RTL, mixed currency signs, large text, TalkBack and background privacy on a physical Android device. Verify desktop settings in the Electron renderer.

## Functional requirements

1. **FR-1 · Data contract.** Reuse desktop calculations and sanitizers. Produce a versioned, strictly validated mobile subset containing only displayed fields, stable transaction references, month keys, per-source coverage, export time, history bounds and completeness. Exclude credentials, raw identifiers, notes, source files, rules and unrelated financial sections. Enforce the selected audience before aggregation.
2. **FR-2 · Publication.** Build one consistent full export on the Mac with a common export ID. Encrypt it separately for each active pairing. Track success, sequence and retries independently per device. This costs one upload per device and simplifies revocation for a small household. Coalesce edits, serialize uploads and retry the newest pending publication after reconnect or restart. Persist a strictly increasing sequence per pairing. A stale retry must never replace a newer publication.
3. **FR-3 · Trust.** Use a reviewed authenticated pairing and encryption implementation across both runtimes. Authenticate the Mac as sender and bind the recipient, protocol version and publication sequence to the encrypted content. Keep private keys on devices. Separate transport authorization for publishing, reading and revoking. No mobile key, invitation secret or financial content in logs.
4. **FR-4 · Delivery.** Proposed transport is a separate Cloudflare Worker with a private R2 bucket, one latest encrypted object per pairing, authenticated conditional upload and conditional download. An unchanged copy costs no second payload download. Use HTTPS. Keep pairing state short-lived and enforce single redemption atomically. No public object URLs, MCP tokens or MCP tool access.
5. **FR-5 · Installation.** Bound payload size, authenticate, verify pairing and sequence, validate schema and atomically activate the new cache with its sequence. Reject tampering, older versions, wrong recipients and unsupported schemas. Keep the last good copy through crashes. On loss of trusted state, pair again. Show an upgrade prompt for incompatible data.
6. **FR-6 · Device protection.** Use macOS Keychain and Android Keystore-backed protection. Require device authentication before opening data, obscure the app switcher and lock on background. Exclude sensitive state from backups and diagnostics. No plaintext file, temporary index or search history on disk.
7. **FR-7 · Visibility.** Give separate labels to source coverage, export and download. Report missing coverage as unknown. On the Mac show mobile and MCP publication status separately, including which service can read each copy.

## What we can reuse

| Existing boundary | Consequence |
| --- | --- |
| [Snapshot builder](../packages/mcp/src/snapshotBuilder.ts) and [adapter](../packages/mcp/src/adapter.ts) | Default six cashflow months and twelve transaction months, capped at 25,000 rows. Reuse collection on the Mac. Add explicit coverage at collection time. Account aliases depend on sorted account membership and are display labels only. |
| [Shared schema](../packages/shared/src/snapshot.ts) | Monthly values currently use `z.unknown()`. Define a narrow validated contract for the fields displayed. Keep the MCP v1 wire format compatible. |
| [Desktop publisher](../apps/desktop/electron/relayPublisher.ts) and [scheduler](../apps/desktop/electron/main.ts) | Reuse the scheduling pattern. The existing publisher posts readable JSON to MCP. Mobile needs independent enablement, credentials and encryption before upload. |
| [Cloud store](../apps/mcp-relay/src/kvStore.ts) | MCP decrypts its copy. Turning on mobile must never enable MCP. If both are enabled, MCP can still read overlapping fields. Separate mobile encryption cannot undo that exposure. |

## Implementation order and release gates

1. **Prove the product locally.** Create an npm workspace at `apps/mobile` with Expo and React Native. Start with fictional data generated through migrated SQLite and the desktop read adapter. Implement all four screens (US-00 through US-02a) using a portable shared schema. Keep Node, Electron, better-sqlite3 and MCP dependencies out of the phone bundle. Compare the same fixture on the Mac and two Android clients, including month rollover, mixed currencies and a partial card feed.
2. **Prove device security before cloud work.** Select a maintained interoperable library and document the pairing protocol, device authentication, lost-key recovery, sender verification and revocation for review. Prove Mac → Android exchange in a native development build on a real phone. Test wrong devices, replay, interrupted setup and reinstall. No personal data until review and negative tests pass.
3. **Connect multiple devices.** Implement US-03 and US-04 over a separate test deployment using fictional exports. Test actual HTTP authorization, conditional writes, interrupted downloads, duplicate delivery and restart. Inspect stored bytes and logs. Test with MCP both off and on, including independent failure and revocation.
4. **Pilot readiness.** Complete US-05 and US-06, including remote enforcement for cloud MCP. Test lost device and local wipe, then run the repeat visit with the Mac asleep and again in airplane mode. Deliver a signed test APK after release checks. No public rollout implied.

**Performance targets to validate** — on the pilot phone with 25,000 fictional rows, show the cached month within two seconds after unlock and search within 300 ms at p95 over 30 searches. Record payload size, peak memory and cold-start time. Begin with an encrypted file and in-memory search. Adopt an encrypted SQLite index only if measurement warrants it. [Expo SQLite guidance](https://docs.expo.dev/versions/latest/sdk/sqlite/#sqlcipher) requires a native build for SQLCipher. Verify cipher availability before writing any sensitive rows. See [Android Keystore](https://developer.android.com/privacy-and-security/keystore) for key use restrictions.

## Scope and future writes

Defer chat, live bank refresh, alerts, iOS, different permissions per device, background sync guarantees and edits. No generic two-way database replication. Cloud storage can observe timing and size, withhold updates or cause outages. Endpoint compromise and access to an unlocked phone remain outside the transport guarantee.

Preserve stable entity identity across exports and test it after recategorization and account additions. A future category edit would reference an entity, its expected revision and a unique operation ID. The Mac would authorize, apply once or report a conflict, then publish the authoritative result. A publication sequence alone cannot detect an edit conflict on a specific transaction. Defer command transport, write credentials and conflict UI until a write story is approved.

## Engineering choices to validate

- Select the library, native build and storage approach through the interoperability and performance gates above. Measure total upload cost with two and four paired devices.
- Confirm the remote pause and retention policy before rollout. The proposed switches preserve pairings and deny reads while off. Deleting stored data is a separate operation.
