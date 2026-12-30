# FamFin

Read [the current project status](docs/PROJECT.md) before resuming project work. It links to the active brief, decisions, roadmap and product requirements.

One coordinator consolidates work and brings consequential decisions to Tom. When handling a delegated assignment, stay within its scope, preserve other work and return your findings and any unresolved trade-offs to the coordinator.

Use fictional examples for design exploration. Keep personal financial records out of design artifacts and coordination notes.

Use npm, Electron, React, Drizzle ORM (`better-sqlite3`), tRPC v11 over sandboxed Electron IPC, and TanStack Query/Router. Keep `packages/backend` free of Electron imports. Use shadcn on Base UI with Hebrew RTL support — always install missing shadcn primitives via `npx shadcn@latest add <component>` in `apps/desktop` (following `.agents/skills/shadcn/SKILL.md`) instead of hand-rolling UI primitives (such as `command`/`cmdk`, `dialog`, `select`, `field`). For forms follow [shadcn's TanStack Form guide](https://ui.shadcn.com/docs/forms/tanstack-form) with Zod validation and accessible field errors.

Prefer TypeScript return-type inference; omit explicit return types unless needed for type guards, recursion, or public boundaries.
