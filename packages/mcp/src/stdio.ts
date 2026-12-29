#!/usr/bin/env node
import path from 'node:path'
import { createReadOnlyBackend, resolveFamFinDbPath } from '@famfin/backend'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  createBackendProposalAdapter,
  createBackendReadAdapter,
} from './adapter.ts'
import { createFamFinMcpServer } from './server.ts'

function resolveDbPath(argv: Array<string>) {
  const dbFlagIndex = argv.indexOf('--db')
  if (dbFlagIndex !== -1 && argv[dbFlagIndex + 1]) {
    return path.resolve(argv[dbFlagIndex + 1])
  }
  if (process.env.FAMFIN_DB_PATH) {
    return path.resolve(process.env.FAMFIN_DB_PATH)
  }
  return resolveFamFinDbPath()
}

async function main() {
  const argv = process.argv.slice(2)
  const dbPath = resolveDbPath(argv)
  const readOnlyOnly = argv.includes('--read-only')

  const readOnly = createReadOnlyBackend({ dbPath })
  const readAdapter = createBackendReadAdapter(readOnly.runQuery)
  const proposalAdapter = readOnlyOnly
    ? undefined
    : createBackendProposalAdapter(readOnly.runQuery)
  const server = createFamFinMcpServer(readAdapter, proposalAdapter)
  const transport = new StdioServerTransport()

  const shutdown = async () => {
    await server.close().catch(() => {})
    readOnly.close()
    process.exit(0)
  }

  process.on('SIGINT', () => {
    void shutdown()
  })
  process.on('SIGTERM', () => {
    void shutdown()
  })

  await server.connect(transport)
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err)
  process.stderr.write(`[famfin-mcp] Fatal error: ${message}\n`)
  process.exit(1)
})
