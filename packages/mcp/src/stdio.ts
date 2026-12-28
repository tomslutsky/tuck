#!/usr/bin/env node
import os from 'node:os'
import path from 'node:path'
import { createReadOnlyBackend } from '@famfin/backend'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createBackendReadAdapter } from './adapter.ts'
import { createFamFinMcpServer } from './server.ts'

function resolveDbPath(argv: Array<string>) {
  const dbFlagIndex = argv.indexOf('--db')
  if (dbFlagIndex !== -1 && argv[dbFlagIndex + 1]) {
    return path.resolve(argv[dbFlagIndex + 1])
  }
  if (process.env.FAMFIN_DB_PATH) {
    return path.resolve(process.env.FAMFIN_DB_PATH)
  }
  if (process.platform === 'darwin') {
    return path.join(
      os.homedir(),
      'Library',
      'Application Support',
      '@famfin',
      'desktop',
      'famfin.db',
    )
  }
  return path.join(os.homedir(), '.famfin', 'famfin.db')
}

async function main() {
  const dbPath = resolveDbPath(process.argv.slice(2))
  const backend = createReadOnlyBackend({ dbPath })
  const adapter = createBackendReadAdapter(backend.runQuery)
  const server = createFamFinMcpServer(adapter)
  const transport = new StdioServerTransport()

  const shutdown = async () => {
    await server.close().catch(() => {})
    backend.close()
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
