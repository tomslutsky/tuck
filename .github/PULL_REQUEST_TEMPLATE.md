## Summary

<!-- Briefly describe what this PR changes and why. -->

## Type of Change

- [ ] New connector / preset / payslip vendor
- [ ] Feature
- [ ] Bug fix
- [ ] Refactor / docs / chores

## Privacy & Quality Checklist

- [ ] **No real financial data** (no personal statements, account numbers, IBKR XMLs, Masleka files, payslips, or tokens) is included in code, tests, fixtures, or screenshots
- [ ] `npm run typecheck` passes across all workspaces
- [ ] `npm test` passes (with tests covering new behavior using fictional fixtures)
- [ ] `npm -w @famfin/desktop run build` succeeds (if desktop UI or shared/backend exports changed)
- [ ] If adding a connector/preset: validated with `npx tsx packages/cli/src/cli.ts validate <file>`
- [ ] UI changes use shadcn primitives (`npx shadcn@latest add ...`) with Hebrew RTL support
- [ ] **CLA**: I have read and agree to the [Tuck Contributor License Agreement](CLA.md)
