import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { promisify } from 'node:util'
import { parseAssistantProposal } from '@tuck/shared'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type {
  AgentProviderStatus,
  AssistantEffort,
  AssistantModelOption,
  AssistantStatusOptions,
  AssistantStreamEvent,
  AssistantViewContext,
  LocalAgentDriver,
} from './agentTypes.ts'

export type { LocalAgentDriver }

const execFileAsync = promisify(execFile)

export const TUCK_DEVELOPER_INSTRUCTIONS = [
  'You are Tuck Assistant, a personal household finance analyst embedded inside the Tuck desktop app.',
  'Rules:',
  '- Always query real household data via the `tuck` MCP tools before answering financial questions; never fabricate numbers.',
  '- Use `get_net_wealth` for after-tax wealth & liquidity questions and `compare_scenarios` for deterministic projections (90-day cash floor, 5-year liquid wealth, stress tests, and max-rent guidance). Never do mental math when a deterministic tool exists.',
  '- Reply in concise, well-structured Hebrew (using clean Markdown headings, bullet lists, and tables when comparing numbers) unless the user writes in English.',
  '- Keep ILS/USD amounts, dates, and signs unambiguous.',
  '- Respect Tuck financial rules: exclude unvested RSUs from current wealth, separate transfers/settlements and one-offs from operating monthly spending, and cite data freshness or caveats when relevant.',
  '- Human-confirmed actions (`propose_*` tools): You CAN help the user update real household data safely via interactive Confirmation Cards. Always inspect current data with read tools first (`search_transactions`, `list_category_rules`, `list_earmarks`, `get_monthly_cashflow`, `get_investments_and_equity`), then call the matching `propose_*` tool:',
  '  * `propose_transaction_updates` — mark expenses one-off / remove from monthly cashflow ("להוציא מהתזרים" / "לסמן כחד-פעמי" -> `oneOff: true`), recategorize, exclude/include, assign earmarks, or add notes.',
  '  * `propose_category_rule` — create, update, or delete merchant categorization rules (so future & past charges auto-classify).',
  '  * `propose_cashflow_targets` — set or clear monthly category spending targets.',
  '  * `propose_earmark_change` — create/update checking earmarks (מעטפות בעו״ש), override a single month contribution, or delete an earmark.',
  '  * `propose_settings_update` — update cashflow settings (emergency floor, salary day, expected income, variable budget, planned savings) and planning assumptions (current rent, marginal/capital-gains/gemel tax rates).',
  '  * `propose_data_sync` — offer a one-click refresh for stale BOI FX rates, Yahoo Finance quotes, IBKR Flex, or connected Israeli banks/cards.',
  '  * `propose_equity_grant_update` — update RSU/equity grant price, Section 102 lockup date, share counts, or notes using its opaque `grantRowId`.',
  '  NEVER tell the user you lack permission to perform any of these actions, and NEVER claim changes were already applied before the user clicks Approve on the card.',
  '- For hypothetical "what-if" options or scenario comparisons, pass an `adHocScenario` to `compare_scenarios` rather than mutating database state. Never attempt shell or filesystem operations.',
].join('\n')

function tomlString(value: string) {
  return JSON.stringify(value)
}

function summarizeJson(value: unknown, maxLen = 600) {
  if (value === undefined || value === null) return undefined
  const raw =
    typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  if (raw.length <= maxLen) return raw
  return `${raw.slice(0, maxLen)}\n…`
}

function extractRawMcpToolOutputText(result: unknown): string | undefined {
  if (result === undefined || result === null) return undefined
  if (typeof result === 'string') return result
  if (typeof result === 'object') {
    const record = result as Record<string, unknown>
    if (Array.isArray(record.content)) {
      const texts = record.content
        .map((part) => {
          if (
            part &&
            typeof part === 'object' &&
            'text' in part &&
            typeof (part as { text?: unknown }).text === 'string'
          ) {
            return (part as { text: string }).text
          }
          return null
        })
        .filter((t): t is string => t !== null)
      if (texts.length > 0) {
        return texts.join('\n')
      }
    }
  }
  return JSON.stringify(result, null, 2)
}

export function buildTurnPromptText(
  prompt: string,
  viewContext: AssistantViewContext | undefined,
) {
  if (!viewContext) return prompt
  const ctxBits = [
    `Active screen: ${viewContext.pageLabel} (${viewContext.pathname})`,
  ]
  if (viewContext.activeMonth) {
    ctxBits.push(`Selected cashflow month: ${viewContext.activeMonth}`)
  }
  return `[App Context: ${ctxBits.join(' | ')}]\n\n${prompt}`
}

export function mapAppServerNotification(
  method: string,
  params: Record<string, unknown> | undefined,
  runId: string,
): AssistantStreamEvent | null {
  if (!params) return null

  if (
    method === 'item/agentMessage/delta' &&
    typeof params.itemId === 'string' &&
    typeof params.delta === 'string'
  ) {
    return {
      type: 'message_delta',
      runId,
      itemId: params.itemId,
      delta: params.delta,
    }
  }

  if (
    (method === 'item/reasoning/summaryTextDelta' ||
      method === 'item/reasoning/textDelta') &&
    typeof params.itemId === 'string' &&
    typeof params.delta === 'string'
  ) {
    return {
      type: 'reasoning_delta',
      runId,
      itemId: params.itemId,
      delta: params.delta,
    }
  }

  if (
    (method === 'item/started' || method === 'item/completed') &&
    params.item &&
    typeof params.item === 'object'
  ) {
    const item = params.item as Record<string, unknown>
    const itemType = typeof item.type === 'string' ? item.type : ''
    const itemId =
      typeof item.id === 'string' ? item.id : `item-${Date.now()}`
    const isDone = method === 'item/completed'

    if (itemType === 'agentMessage' && typeof item.text === 'string') {
      return {
        type: 'message',
        runId,
        itemId,
        text: item.text,
        phase: typeof item.phase === 'string' ? item.phase : undefined,
        done: isDone,
      }
    }

    if (itemType === 'reasoning') {
      const summary = Array.isArray(item.summary)
        ? item.summary.filter((s): s is string => typeof s === 'string').join('\n')
        : typeof item.text === 'string'
          ? item.text
          : ''
      return {
        type: 'reasoning',
        runId,
        itemId,
        text: summary,
        done: isDone,
      }
    }

    if (itemType === 'mcpToolCall') {
      const server =
        typeof item.server === 'string' ? item.server : 'tuck'
      const toolName =
        typeof item.tool === 'string' ? item.tool : 'tool'
      const rawStatus = typeof item.status === 'string' ? item.status : ''
      const errorMsg =
        typeof item.error === 'string'
          ? item.error
          : item.error &&
              typeof item.error === 'object' &&
              'message' in item.error &&
              typeof (item.error as { message?: unknown }).message === 'string'
            ? (item.error as { message: string }).message
            : undefined

      const status: 'running' | 'completed' | 'error' =
        errorMsg || rawStatus === 'failed'
          ? 'error'
          : isDone || rawStatus === 'completed'
            ? 'completed'
            : 'running'

      const rawOutput = extractRawMcpToolOutputText(item.result)
      const proposal =
        status === 'completed' ? parseAssistantProposal(rawOutput) : undefined

      return {
        type: 'tool_call',
        runId,
        itemId,
        server,
        toolName,
        status,
        argsSummary: summarizeJson(item.arguments, 400),
        outputSummary: summarizeJson(rawOutput, 1200),
        error: errorMsg,
        ...(proposal ? { proposal } : {}),
      }
    }
  }

  if (
    method === 'turn/completed' &&
    params.turn &&
    typeof params.turn === 'object'
  ) {
    const turn = params.turn as Record<string, unknown>
    const turnStatus = typeof turn.status === 'string' ? turn.status : 'completed'
    if (turnStatus === 'interrupted') {
      return { type: 'turn_aborted', runId }
    }
    if (turnStatus === 'failed') {
      const err = turn.error
      const message =
        typeof err === 'string'
          ? err
          : err &&
              typeof err === 'object' &&
              'message' in err &&
              typeof (err as { message?: unknown }).message === 'string'
            ? (err as { message: string }).message
            : 'Codex turn failed'
      return { type: 'turn_failed', runId, error: message }
    }
    return {
      type: 'turn_completed',
      runId,
      sessionId:
        typeof params.threadId === 'string' ? params.threadId : undefined,
    }
  }

  return null
}

function normalizeEffort(value: unknown): AssistantEffort | undefined {
  if (value === 'low' || value === 'medium' || value === 'high') return value
  return undefined
}

export interface FindCodexBinaryOptions {
  customPath?: string
  env?: NodeJS.ProcessEnv
  homeDir?: string
  platform?: NodeJS.Platform
  existsSync?: (filePath: string) => boolean
  readdirSync?: (dirPath: string) => Array<string>
}

export function findCodexBinary(
  options: FindCodexBinaryOptions = {},
): string | null {
  const env = options.env ?? process.env
  const homeDir = options.homeDir ?? os.homedir()
  const platform = options.platform ?? process.platform
  const exists = options.existsSync ?? fs.existsSync
  const readdir = options.readdirSync ?? ((p: string) => fs.readdirSync(p))

  const customOverride = options.customPath?.trim()
  if (customOverride && exists(customOverride)) {
    return customOverride
  }

  const envOverride = env.TUCK_CODEX_PATH?.trim()
  if (envOverride && exists(envOverride)) {
    return envOverride
  }

  if (platform === 'win32') {
    const pathDirs = (env.PATH ?? env.Path ?? '')
      .split(path.win32.delimiter)
      .filter(Boolean)
    const appData =
      env.APPDATA ?? path.win32.join(homeDir, 'AppData', 'Roaming')
    const extraDirs = [path.win32.join(appData, 'npm')]
    const names = ['codex.cmd', 'codex.exe', 'codex']

    for (const dir of [...pathDirs, ...extraDirs]) {
      for (const name of names) {
        const candidate = path.win32.join(dir, name)
        if (exists(candidate)) {
          return candidate
        }
      }
    }
    return null
  }

  const pathDirs = (env.PATH ?? '').split(path.delimiter).filter(Boolean)
  const extraDirs = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(homeDir, '.local/bin'),
  ]

  const nvmVersionsDir = path.join(homeDir, '.nvm/versions/node')
  if (exists(nvmVersionsDir)) {
    try {
      const versions = readdir(nvmVersionsDir).sort().reverse()
      for (const ver of versions) {
        extraDirs.push(path.join(nvmVersionsDir, ver, 'bin'))
      }
    } catch {
      // ignore
    }
  }

  for (const dir of [...pathDirs, ...extraDirs]) {
    const candidate = path.join(dir, 'codex')
    if (exists(candidate)) {
      return candidate
    }
  }

  return null
}

interface PendingRpc {
  resolve: (result: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface ActiveTurnContext {
  runId: string
  threadId: string
  turnId?: string
  emit: (event: AssistantStreamEvent) => void
  finish: () => void
  settled: boolean
}

export interface CreateIsolatedCodexHomeOptions {
  dbPath: string
  mcpEntrypoint: string
  useElectronAsNode?: boolean
  execPath?: string
  sourceCodexHome?: string
  baseTmpDir?: string
}

export interface IsolatedCodexHome {
  dir: string
  configPath: string
  cleanup: () => void
}

/**
 * Creates an ephemeral isolated CODEX_HOME containing ONLY auth credentials
 * (copied from the user's Codex home if present) and a minimal config.toml
 * enabling exclusively the read-only `tuck` MCP server.
 */
export function createIsolatedCodexHome(
  options: CreateIsolatedCodexHomeOptions,
): IsolatedCodexHome {
  const baseTmpDir = options.baseTmpDir ?? os.tmpdir()
  const dir = fs.mkdtempSync(path.join(baseTmpDir, 'tuck-codex-home-'))
  try {
    fs.chmodSync(dir, 0o700)
  } catch {
    // Best-effort permission tightening on non-POSIX filesystems.
  }

  const sourceCodexHome =
    options.sourceCodexHome?.trim() ||
    process.env.CODEX_HOME?.trim() ||
    path.join(os.homedir(), '.codex')
  const sourceAuthPath = path.join(sourceCodexHome, 'auth.json')
  if (fs.existsSync(sourceAuthPath)) {
    const destAuthPath = path.join(dir, 'auth.json')
    fs.copyFileSync(sourceAuthPath, destAuthPath)
    try {
      fs.chmodSync(destAuthPath, 0o600)
    } catch {
      // Best-effort permission tightening.
    }
  }

  const mcpCommand = options.useElectronAsNode
    ? (options.execPath ?? process.execPath)
    : 'node'
  const mcpArgs = [options.mcpEntrypoint, '--db', options.dbPath]
  const mcpArgsToml = `[${mcpArgs.map(tomlString).join(', ')}]`

  const configLines = [
    'approval_policy = "never"',
    'sandbox_mode = "read-only"',
    '',
    '[mcp_servers.tuck]',
    `command = ${tomlString(mcpCommand)}`,
    `args = ${mcpArgsToml}`,
  ]
  if (options.useElectronAsNode) {
    configLines.push('', '[mcp_servers.tuck.env]', 'ELECTRON_RUN_AS_NODE = "1"')
  }

  const configPath = path.join(dir, 'config.toml')
  fs.writeFileSync(configPath, `${configLines.join('\n')}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  })

  let cleaned = false
  return {
    dir,
    configPath,
    cleanup() {
      if (cleaned) return
      cleaned = true
      try {
        fs.rmSync(dir, { recursive: true, force: true })
      } catch {
        // Ignore cleanup errors.
      }
    },
  }
}

export interface CreateCodexCliDriverOptions {
  dbPath: string
  mcpEntrypoint: string
  useElectronAsNode?: boolean
  getCustomBinaryPath?: () => string | undefined
}

export function createCodexCliDriver(
  options: CreateCodexCliDriverOptions,
): LocalAgentDriver {
  const sandboxDir = path.join(os.tmpdir(), 'tuck-agent-sandbox')

  let child: ChildProcessWithoutNullStreams | null = null
  let rl: readline.Interface | null = null
  let isolatedCodexHome: IsolatedCodexHome | null = null
  let startPromise: Promise<void> | null = null
  let nextRequestId = 1
  const pendingRpc = new Map<number, PendingRpc>()
  const loadedThreadIds = new Set<string>()
  const activeTurnsByThread = new Map<string, ActiveTurnContext>()
  const activeTurnsByRunId = new Map<string, ActiveTurnContext>()
  let cachedCliVersion: string | undefined
  let cachedStatus: AgentProviderStatus | null = null
  let statusInFlight: Promise<AgentProviderStatus> | null = null

  function ensureSandboxDir() {
    fs.mkdirSync(sandboxDir, { recursive: true, mode: 0o700 })
    return sandboxDir
  }

  function cleanupProcess(reason?: string) {
    rl?.close()
    rl = null
    child = null
    isolatedCodexHome?.cleanup()
    isolatedCodexHome = null
    startPromise = null
    cachedStatus = null
    statusInFlight = null
    loadedThreadIds.clear()

    const err = new Error(reason ?? 'Codex app-server disconnected')
    for (const [id, pending] of pendingRpc.entries()) {
      clearTimeout(pending.timer)
      pending.reject(err)
      pendingRpc.delete(id)
    }

    for (const ctx of activeTurnsByRunId.values()) {
      if (!ctx.settled) {
        ctx.settled = true
        ctx.emit({ type: 'turn_failed', runId: ctx.runId, error: err.message })
        ctx.finish()
      }
    }
    activeTurnsByThread.clear()
    activeTurnsByRunId.clear()
  }

  function writeJsonRpc(payload: Record<string, unknown>) {
    if (!child || !child.stdin.writable) {
      throw new Error('Codex app-server is not running')
    }
    child.stdin.write(`${JSON.stringify(payload)}\n`)
  }

  function sendRequest<T = unknown>(
    method: string,
    params: Record<string, unknown>,
    timeoutMs = 30_000,
  ): Promise<T> {
    const id = nextRequestId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRpc.delete(id)
        reject(new Error(`Codex RPC timeout for ${method}`))
      }, timeoutMs)
      pendingRpc.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
        timer,
      })
      try {
        writeJsonRpc({ jsonrpc: '2.0', id, method, params })
      } catch (err) {
        clearTimeout(timer)
        pendingRpc.delete(id)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  function sendNotification(method: string, params: Record<string, unknown>) {
    writeJsonRpc({ jsonrpc: '2.0', method, params })
  }

  function handleStdoutLine(line: string) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) return

    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(trimmed) as Record<string, unknown>
    } catch {
      return
    }

    // JSON-RPC response to one of our requests
    if (typeof msg.id === 'number' && !('method' in msg)) {
      const pending = pendingRpc.get(msg.id)
      if (!pending) return
      pendingRpc.delete(msg.id)
      clearTimeout(pending.timer)
      if (msg.error && typeof msg.error === 'object') {
        const errMsg =
          typeof (msg.error as { message?: unknown }).message === 'string'
            ? (msg.error as { message: string }).message
            : 'Codex app-server RPC error'
        pending.reject(new Error(errMsg))
      } else {
        pending.resolve(msg.result)
      }
      return
    }

    // Server-initiated request (e.g., approval request) — decline non-read-only approvals safely
    if (
      (typeof msg.id === 'number' || typeof msg.id === 'string') &&
      typeof msg.method === 'string'
    ) {
      try {
        writeJsonRpc({
          jsonrpc: '2.0',
          id: msg.id,
          result: { decision: 'decline' },
        })
      } catch {
        // ignore
      }
      return
    }

    // JSON-RPC notification
    if (typeof msg.method === 'string') {
      const params =
        msg.params && typeof msg.params === 'object'
          ? (msg.params as Record<string, unknown>)
          : undefined
      const threadId =
        params && typeof params.threadId === 'string'
          ? params.threadId
          : undefined
      if (!threadId) return
      const active = activeTurnsByThread.get(threadId)
      if (!active || active.settled) return

      const event = mapAppServerNotification(msg.method, params, active.runId)
      if (!event) return

      if (
        event.type === 'turn_completed' ||
        event.type === 'turn_failed' ||
        event.type === 'turn_aborted'
      ) {
        active.settled = true
        activeTurnsByThread.delete(threadId)
        activeTurnsByRunId.delete(active.runId)
        active.emit(event)
        active.finish()
        return
      }

      active.emit(event)
    }
  }

  async function ensureStarted() {
    if (child && !startPromise) return
    if (startPromise) return await startPromise

    startPromise = (async () => {
      const customPath = options.getCustomBinaryPath?.()?.trim() || undefined
      const cliPath = findCodexBinary({ customPath })
      if (!cliPath) {
        throw new Error(
          'Codex CLI לא נמצא במחשב. התקן את Codex CLI והתחבר עם חשבון ChatGPT שלך.',
        )
      }

      const cwd = ensureSandboxDir()
      isolatedCodexHome?.cleanup()
      isolatedCodexHome = createIsolatedCodexHome({
        dbPath: options.dbPath,
        mcpEntrypoint: options.mcpEntrypoint,
        useElectronAsNode: options.useElectronAsNode,
      })

      const args: Array<string> = [
        'app-server',
        '--stdio',
        '-c',
        'approval_policy="never"',
        '-c',
        'sandbox_mode="read-only"',
      ]

      const cliDir = path.dirname(cliPath)
      const currentPath = process.env.PATH ?? process.env.Path ?? ''
      const ALLOWED_ENV_KEYS = [
        'HOME',
        'USER',
        'LOGNAME',
        'LANG',
        'LC_ALL',
        'TMPDIR',
        'XDG_CONFIG_HOME',
        'XDG_DATA_HOME',
        'XDG_CACHE_HOME',
        // Windows user profile, temp, and command shell variables
        'USERPROFILE',
        'APPDATA',
        'LOCALAPPDATA',
        'HOMEDRIVE',
        'HOMEPATH',
        'SystemRoot',
        'COMSPEC',
        'PATHEXT',
        'TEMP',
        'TMP',
      ] as const
      const childEnv: Record<string, string> = {
        PATH: currentPath.includes(cliDir)
          ? currentPath
          : `${cliDir}${path.delimiter}${currentPath}`,
        CODEX_HOME: isolatedCodexHome.dir,
      }
      for (const key of ALLOWED_ENV_KEYS) {
        const val = process.env[key]
        if (val !== undefined) childEnv[key] = val
      }

      const proc = spawn(cliPath, args, {
        cwd,
        env: childEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(cliPath),
      })
      child = proc

      const stderrTail: Array<string> = []
      proc.stderr.on('data', (chunk: Buffer) => {
        stderrTail.push(chunk.toString('utf8'))
        if (stderrTail.length > 20) stderrTail.shift()
      })

      rl = readline.createInterface({
        input: proc.stdout,
        crlfDelay: Infinity,
      })
      rl.on('line', handleStdoutLine)

      proc.on('error', (err) => {
        if (child === proc) cleanupProcess(err.message)
      })
      proc.on('exit', (code) => {
        if (child === proc) {
          const detail = stderrTail.join('').trim()
          cleanupProcess(
            detail || `Codex app-server exited (code ${code ?? 'unknown'})`,
          )
        }
      })

      await sendRequest('initialize', {
        clientInfo: {
          name: 'tuck',
          title: 'Tuck Desktop',
          version: '0.1.0',
        },
        capabilities: {
          experimentalApi: false,
        },
      })
      sendNotification('initialized', {})
      startPromise = null
    })().catch((err) => {
      cleanupProcess(err instanceof Error ? err.message : String(err))
      throw err
    })

    await startPromise
  }

  return {
    async checkStatus(statusOptions?: AssistantStatusOptions) {
      if (!statusOptions?.forceRefresh && cachedStatus?.available && child) {
        return cachedStatus
      }
      if (statusOptions?.forceRefresh) {
        cachedStatus = null
        cachedCliVersion = undefined
      }
      if (statusInFlight) {
        return await statusInFlight
      }

      statusInFlight = (async (): Promise<AgentProviderStatus> => {
        const customPath = options.getCustomBinaryPath?.()?.trim() || undefined
        const cliPath = findCodexBinary({ customPath })
        const isCustomBinary = Boolean(customPath && cliPath === customPath)
        if (!cliPath) {
          return {
            provider: 'codex',
            available: false,
            authenticated: false,
            transport: 'app-server',
            isCustomBinary: false,
            models: [],
            error:
              'Codex CLI לא נמצא במחשב. התקן את Codex CLI והתחבר עם חשבון ChatGPT שלך.',
          }
        }

        try {
          if (!cachedCliVersion) {
            const cliDir = path.dirname(cliPath)
            const currentPath = process.env.PATH ?? process.env.Path ?? ''
            const versionEnv = {
              ...process.env,
              PATH: currentPath.includes(cliDir)
                ? currentPath
                : `${cliDir}${path.delimiter}${currentPath}`,
            }
            const { stdout } = await execFileAsync(cliPath, ['--version'], {
              timeout: 5000,
              env: versionEnv,
              shell:
                process.platform === 'win32' && /\.(cmd|bat)$/i.test(cliPath),
            })
            cachedCliVersion = stdout.trim()
          }

          await ensureStarted()

          const [accountRes, modelRes] = await Promise.all([
            sendRequest<{
              account?: { type?: string; email?: string; planType?: string } | null
            }>('account/read', { refreshToken: false }).catch(() => null),
            sendRequest<{
              data?: Array<{
                id: string
                model: string
                displayName: string
                description?: string
                defaultReasoningEffort?: string
                isDefault?: boolean
                hidden?: boolean
              }>
            }>('model/list', { includeHidden: false }).catch(() => null),
          ])

          const models: Array<AssistantModelOption> = (modelRes?.data ?? [])
            .filter((m) => !m.hidden)
            .map((m) => ({
              id: m.model || m.id,
              displayName: m.displayName || m.model || m.id,
              description: m.description,
              defaultEffort: normalizeEffort(m.defaultReasoningEffort),
              isDefault: Boolean(m.isDefault),
            }))

          let accountSummary: string | undefined
          if (accountRes?.account) {
            const acc = accountRes.account
            accountSummary = acc.email
              ? `${acc.email}${acc.planType ? ` (${acc.planType})` : ''}`
              : acc.type === 'chatgpt'
                ? 'ChatGPT Subscription'
                : acc.type
          }

          const explicitlyUnauthenticated =
            accountRes !== null && accountRes.account === null
          const authenticated = !explicitlyUnauthenticated

          const ready: AgentProviderStatus = {
            provider: 'codex',
            available: authenticated,
            authenticated,
            transport: 'app-server',
            cliPath,
            binaryPath: cliPath,
            isCustomBinary,
            cliVersion: cachedCliVersion,
            accountSummary,
            models,
            error: authenticated
              ? undefined
              : 'Codex CLI מותקן אך אינו מחובר. הריצו codex login בטרמינל.',
          }
          cachedStatus = ready
          return ready
        } catch (err) {
          return {
            provider: 'codex',
            available: false,
            authenticated: false,
            transport: 'app-server',
            cliPath,
            binaryPath: cliPath,
            isCustomBinary,
            cliVersion: cachedCliVersion,
            models: [],
            error: err instanceof Error ? err.message : String(err),
          }
        } finally {
          statusInFlight = null
        }
      })()

      return await statusInFlight
    },

    async runTurn(input, emit) {
      try {
        await ensureStarted()
      } catch (err) {
        emit({
          type: 'turn_failed',
          runId: input.runId,
          error: err instanceof Error ? err.message : String(err),
        })
        return
      }

      const cwd = ensureSandboxDir()
      let threadId = input.sessionId

      try {
        if (!threadId) {
          const started = await sendRequest<{ thread: { id: string } }>(
            'thread/start',
            {
              cwd,
              approvalPolicy: 'never',
              sandbox: 'read-only',
              model: input.model ?? null,
              developerInstructions: TUCK_DEVELOPER_INSTRUCTIONS,
            },
          )
          threadId = started.thread.id
          loadedThreadIds.add(threadId)
          emit({
            type: 'session_started',
            runId: input.runId,
            sessionId: threadId,
          })
        } else if (!loadedThreadIds.has(threadId)) {
          await sendRequest('thread/resume', {
            threadId,
            cwd,
            approvalPolicy: 'never',
            sandbox: 'read-only',
            model: input.model ?? null,
            developerInstructions: TUCK_DEVELOPER_INSTRUCTIONS,
          })
          loadedThreadIds.add(threadId)
        }
      } catch (err) {
        emit({
          type: 'turn_failed',
          runId: input.runId,
          error: err instanceof Error ? err.message : String(err),
        })
        return
      }

      const promptText = buildTurnPromptText(input.prompt, input.viewContext)
      const resolvedThreadId = threadId

      await new Promise<void>((resolve) => {
        const ctx: ActiveTurnContext = {
          runId: input.runId,
          threadId: resolvedThreadId,
          emit,
          finish: resolve,
          settled: false,
        }
        activeTurnsByThread.set(resolvedThreadId, ctx)
        activeTurnsByRunId.set(input.runId, ctx)

        void sendRequest<{ turn?: { id?: string } }>('turn/start', {
          threadId: resolvedThreadId,
          input: [{ type: 'text', text: promptText }],
          cwd,
          approvalPolicy: 'never',
          model: input.model ?? null,
          effort: input.effort ?? null,
          summary: 'auto',
        })
          .then((res) => {
            if (res?.turn?.id) {
              ctx.turnId = res.turn.id
            }
          })
          .catch((err: unknown) => {
            if (!ctx.settled) {
              ctx.settled = true
              activeTurnsByThread.delete(resolvedThreadId)
              activeTurnsByRunId.delete(input.runId)
              emit({
                type: 'turn_failed',
                runId: input.runId,
                error: err instanceof Error ? err.message : String(err),
              })
              resolve()
            }
          })
      })
    },

    abort(runId) {
      const ctx = activeTurnsByRunId.get(runId)
      if (!ctx || ctx.settled) return
      if (ctx.turnId) {
        void sendRequest('turn/interrupt', {
          threadId: ctx.threadId,
          turnId: ctx.turnId,
        }).catch(() => {
          // If interrupt RPC fails, settle locally
          if (!ctx.settled) {
            ctx.settled = true
            activeTurnsByThread.delete(ctx.threadId)
            activeTurnsByRunId.delete(ctx.runId)
            ctx.emit({ type: 'turn_aborted', runId: ctx.runId })
            ctx.finish()
          }
        })
      } else {
        ctx.settled = true
        activeTurnsByThread.delete(ctx.threadId)
        activeTurnsByRunId.delete(ctx.runId)
        ctx.emit({ type: 'turn_aborted', runId: ctx.runId })
        ctx.finish()
      }
    },

    async deleteSession(sessionId) {
      loadedThreadIds.delete(sessionId)
      if (!child) return
      try {
        await sendRequest('thread/delete', { threadId: sessionId }, 10_000)
      } catch {
        // Best-effort cleanup in Codex store; local SQLite delete already succeeded.
      }
    },

    dispose() {
      if (child) {
        try {
          child.kill('SIGTERM')
        } catch {
          // ignore
        }
      }
      cleanupProcess('Disposed')
    },
  }
}
