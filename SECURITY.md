# Security Policy

Tuck is a **local-first** household finance application. Financial privacy and credential isolation are core invariants of the architecture.

## Security Boundaries

- **Local-only data**: Financial records live in a local SQLite database on the user's machine; backups are written with `0600` permissions.
- **OS secret storage**: Bank credentials, IBKR Flex tokens, and Cloudflare relay publish tokens are stored in macOS Keychain (or Electron `safeStorage` on other platforms) — never in SQLite or plaintext config files.
- **Read-only AI boundary**: Both the local MCP server (`packages/mcp`) and the optional Cloudflare Workers relay (`apps/mcp-relay`) open data strictly read-only, strip raw account/policy/grant numbers in favor of opaque aliases, and never expose credentials.
- **In-memory payslip parsing**: Payslip PDFs are parsed locally in memory and never persisted to disk or SQLite.
- **Redacted logs**: Local crash/error logs automatically redact Bearer tokens, cookies, passphrases, and API keys.

## Reporting a Vulnerability

If you discover a security vulnerability (credential leakage, IPC/sandbox bypass, OAuth/relay weakness, SQL injection, or OTA verification bypass):

1. **Please do NOT open a public GitHub issue.**
2. Use GitHub's private **Security Advisories** ("Report a vulnerability" under the repository's **Security** tab) to report it privately.
3. Include steps to reproduce and the affected commit/version. Do **not** include real personal financial data in your report.
