# Tuck Android pilot

The Android pilot reads encrypted snapshots from a paired Mac. The unpaired demo and web preview use fictional data. Use the fixture for QA and keep real records out of screenshots and test artifacts.

## Web preview

From the repo root run `npm run dev:mobile:web` and open [the local preview](http://127.0.0.1:5182/). The browser renders a separate demo home and shares the other screens with Android via React Native Web. It imports fictional data directly and excludes the native connection, camera and secure storage. Use the width selector, toggle dark mode and try opening a category in a different month. Verify hardware behavior, text metrics and gestures on Android.

Run `npm -w @tuck/mobile run build:web` to check a production web bundle.

## Start on Android

Use Node.js 22.22.2+ or 24 LTS and npm. Start an Android emulator from Android Studio, or connect a physical Android device with USB debugging enabled. From the repository root, install dependencies, start the app, and run the mobile typecheck in a separate terminal.

```sh
npm install
npm run dev:android
npm -w @tuck/mobile run typecheck
```

## Manual QA

In Expo Go, load the demo from Metro before switching to airplane mode. Only test cold starts in an installed build with an embedded bundle. The command `npm -w @tuck/mobile run bundle` verifies the production Android export without creating an APK. Record which build and device you used.

| Tab | Check against the fictional fixture |
| --- | --- |
| בית | Check the dated summary, operating total, upcoming card debits where available, and source gaps. Follow the summary links to the relevant month or transactions. |
| תזרים | Check income, operating spending, one-offs, refunds, transfers, and the partial card feed. For the Jerusalem month-rollover case, expect the last covered month by name and the new month to show as uncovered. |
| תנועות | Search for a known fictional refund, filter by month and category, and open its details. Check amount, currency, and installment or pending status where present. Go back and confirm the filters persist. Search for an absent charge and check the coverage caveat alongside the empty result. |
| הון | Check the ILS total and masked account breakdown against the fixture. Review original currencies, valuation dates, accessible and restricted amounts, and any missing rates or providers. Missing values should remain unknown. |

Compare the same fixture on two Android clients. On a physical phone, check RTL layout, mixed Hebrew and currency text, large font sizes, and TalkBack navigation.

## Pairing and local verification

Run `npm run test:mobile` at the root for the publisher, shared crypto, snapshot projection and transport tests. Use an isolated Mac profile containing fictional data for the hardware pilot. The mobile app starts with the demo whenever no pairing exists. Use a standalone Android build for private data after review. Development builds and Expo Go run code supplied by Metro.

1. Configure a dedicated [mobile Worker](../mobile-sync/README.md) in the desktop mobile settings and turn on mobile sync. MCP credentials and deployment are separate.
2. Add a device, then tap the connection control in the Android header. Scan the invitation within five minutes. Only scan the QR shown by your Mac, which contains confidential pairing material.
3. After the scan is verified, approve the device on the Mac. The phone checks for its first export automatically. Repeat for each device.
4. Background the app, disable network, then unlock with enrolled biometrics. Check the saved copy. Change a category on the Mac, reconnect and check for updates. Compare the source dates, export date and last download.
5. Pause on the Mac, then resume and revoke only one device. Confirm that the other device continues to refresh. Local deletion and remote revocation are separate operations. Re-pair after a biometric key reset.

## Data boundary

The phone creates its key locally. The QR pins the desktop public key. A QR-only secret authenticates the invitation and both public keys using HMAC-SHA256. The Mac verifies the resulting read credential hash before offering approval. Anyone who sees the QR can request approval, so scan privately and cancel unexpected requests. The Mac encrypts a fresh copy per recipient with X25519, HKDF-SHA256 and XChaCha20-Poly1305 from Noble. The pairing ID, both keys and sequence are bound to the ciphertext. This design uses static pairing keys and does not provide forward secrecy. The service sees timing, routing and payload sizes and may withhold updates.

Android stores pairing secrets with authenticated SecureStore access. The offline file contains the encrypted envelope. After a verified update, SecureStore records which file to use and its sequence. A lost device can retain earlier data. Revocation prevents later publications. The independent MCP service can still read overlapping information when enabled. The mobile channel has not had an independent security review.


## Reading the paired home

The Mac computes variable spending from the desktop cashflow ledger in ILS. Scheduled installments, fixed costs, estimated recurring charges, committed savings and one-off spending reduce the available amount. Card settlements do not reduce it again. The comparison uses cumulative variable spending through the same day in each of three previous months. The forecast uses their remaining daily spending. Coverage warnings apply to both.

An active monthly charge last expected in the preceding month can reserve one estimated occurrence in the current month when no payment was found. Its previous occurrence is marked unconfirmed. No overdue balance is added. The estimate uses the last amount, so verify changed or cancelled subscriptions on the Mac.

The mobile export can include a card issuer and four trailing digits. The publisher links a charge to completed transactions only when their net total for the billing date matches in the same currency to the cent. A date inferred from an open balance is labeled as estimated. Unmatched balances remain visible without invented dates. Card details are confined to the encrypted mobile channel.

The Mac keeps up to 366 daily observations of the displayed pre-tax wealth total in the encrypted publisher state. Each publish replaces that day's observation. The phone draws the trend after observations on two different dates. It never reconstructs earlier balances from today's assets.
