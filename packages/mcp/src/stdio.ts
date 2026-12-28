#!/usr/bin/env node
import os from 'node:os'
import path from 'node:path'
import {
  createReadOnlyBackend,
  createScenarioScopedBackend,
} from '@famfin/backend'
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
  const argv = process.argv.slice(2)
  const dbPath = resolveDbPath(argv)
  const allowScenarioWrites = argv.includes('--allow-scenario-writes')

  let closeBackend: () => void
  let server: ReturnType<typeof createFamFinMcpServer>
  if (allowScenarioWrites) {
    const scoped = createScenarioScopedBackend({ dbPath })
    closeBackend = () => scoped.close()
    const adapter = createBackendReadAdapter(scoped.runQuery)
    server = createFamFinMcpServer(adapter, {
      scenarioWriter: {
        upsertScenario: scoped.upsertScenario,
        deleteScenario: scoped.deleteScenario,
      },
    })
  } else {
    const readOnly = createReadOnlyBackend({ dbPath })
    closeBackend = () => readOnly.close()
    const adapter = createBackendReadAdapter(readOnly.runQuery)
    server = createFamFinMcpServer(adapter)
  }
  const transport = new StdioServerTransport()

  const shutdown = async () => {
    await server.close().catch(() => {})
    closeBackend()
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
