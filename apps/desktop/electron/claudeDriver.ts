import { execFile, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { promisify } from 'node:util'
import { parseAssistantProposal } from '@tuck/shared'
import {
  TUCK_DEVELOPER_INSTRUCTIONS,
  buildTurnPromptText,
} from './codexDriver.ts'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type {
  AgentProviderStatus,
  AssistantModelOption,
  AssistantSendInput,
  AssistantStatusOptions,
  AssistantStreamEvent,
  LocalAgentDriver,
} from './agentTypes.ts'

const execFileAsync = promisify(execFile)

export const CLAUDE_ALLOWED_TOOLS = 'mcp__tuck__*'

export const CLAUDE_DISALLOWED_TOOLS = [
  'Bash',
  'Edit',
  'Write',
  'MultiEdit',
  'NotebookEdit',
  'WebFetch',
  'WebSearch',
  'Read',
  'Glob',
  'Grep',
  'Agent',
].join(',')

export const CLAUDE_ALLOWED_ENV_KEYS = [
  'HOME',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_CACHE_HOME',
  'CLAUDE_CONFIG_DIR',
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

export const CLAUDE_DEFAULT_MODELS: Array<AssistantModelOption> = [
  {
    id: 'sonnet',
    displayName: 'Claude Sonnet',
    description: 'מהיר ומאוזן לשאלות פיננסיות',
    defaultEffort: 'low',
    isDefault: true,
  },
  {
    id: 'opus',
    displayName: 'Claude Opus',
    description: 'ניתוח מעמיק לשאלות מורכבות',
    defaultEffort: 'medium',
    isDefault: false,
  },
  {
    id: 'haiku',
    displayName: 'Claude Haiku',
    description: 'מהיר במיוחד לשאלות קצרות',
    defaultEffort: 'low',
    isDefault: false,
  },
]

export interface ClaudeMcpServerConfig {
  command: string
  args: Array<string>
  env?: Record<string, string>
}

export interface ClaudeMcpConfigFile {
  mcpServers: {
    tuck: ClaudeMcpServerConfig
  }
}

export interface CreateClaudeCliDriverOptions {
  dbPath: string
  mcpEntrypoint: string
  useElectronAsNode?: boolean
  getCustomBinaryPath?: () => string | undefined
}

export interface ClaudeDriver extends LocalAgentDriver {
  interrupt: (runId: string) => void
}

function summarizeJson(value: unknown, maxLen = 600) {
  if (value === undefined || value === null) return undefined
  const raw =
    typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  if (raw.length <= maxLen) return raw
  return `${raw.slice(0, maxLen)}\n…`
}

function extractRawToolResultText(content: unknown): string | undefined {
  if (content === undefined || content === null) return undefined
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    const texts = content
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
  return JSON.stringify(content, null, 2)
}

export function stripTuckMcpPrefix(toolName: string) {
  return toolName.replace(/^mcp__tuck__/, '')
}

export function buildClaudeSubprocessEnv(
  cliPath: string,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const cliDir = path.dirname(cliPath)
  const currentPath = sourceEnv.PATH ?? sourceEnv.Path ?? ''
  const pathParts = currentPath.split(path.delimiter).filter(Boolean)
  const nextPath = pathParts.includes(cliDir)
    ? currentPath
    : [cliDir, ...pathParts].join(path.delimiter)

  const childEnv: Record<string, string> = {
    PATH: nextPath,
  }
  for (const key of CLAUDE_ALLOWED_ENV_KEYS) {
    const val = sourceEnv[key]
    if (val !== undefined) childEnv[key] = val
  }
  return childEnv
}

function needsWindowsShell(cliPath: string) {
  return process.platform === 'win32' && /\.(cmd|bat)$/i.test(cliPath)
}

export function buildClaudeMcpConfig(
  options: CreateClaudeCliDriverOptions,
): ClaudeMcpConfigFile {
  const command = options.useElectronAsNode ? process.execPath : 'node'
  const args = [options.mcpEntrypoint, '--db', options.dbPath]
  return {
    mcpServers: {
      tuck: {
        command,
        args,
        ...(options.useElectronAsNode
          ? { env: { ELECTRON_RUN_AS_NODE: '1' } }
          : {}),
      },
    },
  }
}

export function writeTempMcpConfig(
  config: ClaudeMcpConfigFile,
  baseDir = os.tmpdir(),
) {
  fs.mkdirSync(baseDir, { recursive: true, mode: 0o700 })
  const token = crypto.randomBytes(8).toString('hex')
  const filePath = path.join(baseDir, `tuck-claude-mcp-${token}.json`)
  fs.writeFileSync(filePath, JSON.stringify(config, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  })
  let cleaned = false
  return {
    filePath,
    cleanup() {
      if (cleaned) return
      cleaned = true
      try {
        fs.rmSync(filePath, { force: true })
      } catch {
        // ignore cleanup errors
      }
    },
  }
}

export interface BuildClaudeArgsInput {
  prompt: string
  mcpConfigPath: string
  sessionId?: string
  model?: string
}

export function buildClaudeArgs(input: BuildClaudeArgsInput): Array<string> {
  const args: Array<string> = [
    '-p',
    input.prompt,
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--mcp-config',
    input.mcpConfigPath,
    '--strict-mcp-config',
    '--allowedTools',
    CLAUDE_ALLOWED_TOOLS,
    '--disallowedTools',
    CLAUDE_DISALLOWED_TOOLS,
    '--append-system-prompt',
    TUCK_DEVELOPER_INSTRUCTIONS,
  ]

  if (input.sessionId) {
    args.push('--resume', input.sessionId)
  }
  if (input.model) {
    args.push('--model', input.model)
  }

  return args
}

export interface FindClaudeBinaryOptions {
  customPath?: string
  env?: NodeJS.ProcessEnv
  homeDir?: string
  platform?: NodeJS.Platform
  existsSync?: (filePath: string) => boolean
  readdirSync?: (dirPath: string) => Array<string>
}

export function findClaudeBinary(
  options: FindClaudeBinaryOptions = {},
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

  const envOverride = env.TUCK_CLAUDE_PATH?.trim()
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
    const names = ['claude.cmd', 'claude.exe', 'claude']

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
    path.join(homeDir, '.local/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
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
    const candidate = path.join(dir, 'claude')
    if (exists(candidate)) {
      return candidate
    }
  }

  return null
}

export function parseClaudeAuthStatusOutput(raw: string): {
  authenticated: boolean
  accountSummary?: string
} | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      const loggedIn =
        parsed.loggedIn === true ||
        parsed.authenticated === true ||
        parsed.isAuthenticated === true
      const explicitlyLoggedOut =
        parsed.loggedIn === false ||
        parsed.authenticated === false ||
        parsed.isAuthenticated === false
      if (!loggedIn && !explicitlyLoggedOut) return null

      const email =
        typeof parsed.email === 'string' && parsed.email.trim()
          ? parsed.email.trim()
          : undefined
      const subType =
        typeof parsed.subscriptionType === 'string' &&
        parsed.subscriptionType.trim()
          ? parsed.subscriptionType.trim()
          : typeof parsed.plan === 'string' && parsed.plan.trim()
            ? parsed.plan.trim()
            : undefined
      const authMethod =
        typeof parsed.authMethod === 'string' && parsed.authMethod.trim()
          ? parsed.authMethod.trim()
          : undefined

      const accountSummary = email
        ? `${email}${subType ? ` (${subType})` : ''}`
        : subType
          ? `Claude (${subType})`
          : authMethod
            ? `Claude (${authMethod})`
            : loggedIn
              ? 'Claude Subscription'
              : undefined

      return { authenticated: loggedIn, accountSummary }
    } catch {
      return null
    }
  }

  if (/not\s+logged\s+in|unauthenticated|logged\s+out/i.test(trimmed)) {
    return { authenticated: false }
  }
  if (/logged\s+in|authenticated/i.test(trimmed)) {
    return { authenticated: true, accountSummary: 'Claude Subscription' }
  }
  return null
}

interface StreamBlockState {
  kind: 'text' | 'thinking' | 'tool_use'
  itemId: string
  toolName?: string
  text: string
}

export interface ClaudeStreamParser {
  feedLine: (line: string) => Array<AssistantStreamEvent>
  hasCompleted: () => boolean
  getSessionId: () => string | undefined
}

export function createClaudeStreamParser(runId: string): ClaudeStreamParser {
  let sessionId: string | undefined
  let sessionEmitted = false
  let completed = false
  let hasEmittedMessage = false
  let messageSeq = 0
  let currentMessageId = `claude-msg-0`

  const activeBlocks = new Map<number, StreamBlockState>()
  const toolNamesById = new Map<string, string>()

  function maybeEmitSession(
    candidate: unknown,
    out: Array<AssistantStreamEvent>,
  ) {
    if (typeof candidate === 'string' && candidate.trim()) {
      sessionId = candidate.trim()
      if (!sessionEmitted) {
        sessionEmitted = true
        out.push({
          type: 'session_started',
          runId,
          sessionId,
        })
      }
    }
  }

  return {
    hasCompleted: () => completed,
    getSessionId: () => sessionId,

    feedLine(line: string): Array<AssistantStreamEvent> {
      const trimmed = line.trim()
      if (!trimmed.startsWith('{')) return []

      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(trimmed) as Record<string, unknown>
      } catch {
        return []
      }

      const events: Array<AssistantStreamEvent> = []
      const msgType = typeof msg.type === 'string' ? msg.type : ''

      if (msgType === 'system') {
        maybeEmitSession(msg.session_id, events)
        return events
      }

      if (
        msgType === 'stream_event' &&
        msg.event &&
        typeof msg.event === 'object'
      ) {
        maybeEmitSession(msg.session_id, events)
        const ev = msg.event as Record<string, unknown>
        const evType = typeof ev.type === 'string' ? ev.type : ''

        if (evType === 'message_start') {
          messageSeq += 1
          const rawMsg =
            ev.message && typeof ev.message === 'object'
              ? (ev.message as Record<string, unknown>)
              : null
          currentMessageId =
            rawMsg && typeof rawMsg.id === 'string'
              ? rawMsg.id
              : `claude-msg-${messageSeq}`
          activeBlocks.clear()
          return events
        }

        if (
          evType === 'content_block_start' &&
          typeof ev.index === 'number' &&
          ev.content_block &&
          typeof ev.content_block === 'object'
        ) {
          const block = ev.content_block as Record<string, unknown>
          const blockType = typeof block.type === 'string' ? block.type : ''
          if (blockType === 'text') {
            const itemId = `${currentMessageId}-text-${ev.index}`
            activeBlocks.set(ev.index, { kind: 'text', itemId, text: '' })
          } else if (blockType === 'thinking') {
            const itemId = `${currentMessageId}-thinking-${ev.index}`
            activeBlocks.set(ev.index, { kind: 'thinking', itemId, text: '' })
          } else if (blockType === 'tool_use') {
            const itemId =
              typeof block.id === 'string'
                ? block.id
                : `${currentMessageId}-tool-${ev.index}`
            const rawName =
              typeof block.name === 'string' ? block.name : 'tool'
            const toolName = stripTuckMcpPrefix(rawName)
            toolNamesById.set(itemId, toolName)
            activeBlocks.set(ev.index, {
              kind: 'tool_use',
              itemId,
              toolName,
              text: '',
            })
            events.push({
              type: 'tool_call',
              runId,
              itemId,
              server: 'tuck',
              toolName,
              status: 'running',
              argsSummary: summarizeJson(block.input, 400),
            })
          }
          return events
        }

        if (
          evType === 'content_block_delta' &&
          typeof ev.index === 'number' &&
          ev.delta &&
          typeof ev.delta === 'object'
        ) {
          const delta = ev.delta as Record<string, unknown>
          const deltaType = typeof delta.type === 'string' ? delta.type : ''
          const blockState = activeBlocks.get(ev.index)
          if (!blockState) return events

          if (deltaType === 'text_delta' && typeof delta.text === 'string') {
            blockState.text += delta.text
            hasEmittedMessage = true
            events.push({
              type: 'message_delta',
              runId,
              itemId: blockState.itemId,
              delta: delta.text,
            })
          } else if (
            deltaType === 'thinking_delta' &&
            typeof delta.thinking === 'string'
          ) {
            blockState.text += delta.thinking
            events.push({
              type: 'reasoning_delta',
              runId,
              itemId: blockState.itemId,
              delta: delta.thinking,
            })
          }
          return events
        }

        if (evType === 'content_block_stop' && typeof ev.index === 'number') {
          const blockState = activeBlocks.get(ev.index)
          if (blockState) {
            if (blockState.kind === 'text' && blockState.text) {
              hasEmittedMessage = true
              events.push({
                type: 'message',
                runId,
                itemId: blockState.itemId,
                text: blockState.text,
                done: true,
              })
            } else if (blockState.kind === 'thinking' && blockState.text) {
              events.push({
                type: 'reasoning',
                runId,
                itemId: blockState.itemId,
                text: blockState.text,
                done: true,
              })
            }
            activeBlocks.delete(ev.index)
          }
          return events
        }

        return events
      }

      if (
        msgType === 'assistant' &&
        msg.message &&
        typeof msg.message === 'object'
      ) {
        maybeEmitSession(msg.session_id, events)
        const assistantMsg = msg.message as Record<string, unknown>
        const baseId =
          typeof assistantMsg.id === 'string'
            ? assistantMsg.id
            : currentMessageId || `claude-msg-${++messageSeq}`
        const content = Array.isArray(assistantMsg.content)
          ? assistantMsg.content
          : []

        content.forEach((rawBlock, index) => {
          if (!rawBlock || typeof rawBlock !== 'object') return
          const block = rawBlock as Record<string, unknown>
          const blockType = typeof block.type === 'string' ? block.type : ''

          if (blockType === 'text' && typeof block.text === 'string') {
            if (block.text.trim()) {
              hasEmittedMessage = true
              events.push({
                type: 'message',
                runId,
                itemId: `${baseId}-text-${index}`,
                text: block.text,
                done: true,
              })
            }
          } else if (
            blockType === 'thinking' &&
            typeof block.thinking === 'string' &&
            block.thinking.trim()
          ) {
            events.push({
              type: 'reasoning',
              runId,
              itemId: `${baseId}-thinking-${index}`,
              text: block.thinking,
              done: true,
            })
          } else if (blockType === 'tool_use') {
            const itemId =
              typeof block.id === 'string'
                ? block.id
                : `${baseId}-tool-${index}`
            const rawName =
              typeof block.name === 'string' ? block.name : 'tool'
            const toolName = stripTuckMcpPrefix(rawName)
            toolNamesById.set(itemId, toolName)
            events.push({
              type: 'tool_call',
              runId,
              itemId,
              server: 'tuck',
              toolName,
              status: 'running',
              argsSummary: summarizeJson(block.input, 400),
            })
          }
        })
        return events
      }

      if (msgType === 'user' && msg.message && typeof msg.message === 'object') {
        const userMsg = msg.message as Record<string, unknown>
        const content = Array.isArray(userMsg.content) ? userMsg.content : []
        for (const rawBlock of content) {
          if (!rawBlock || typeof rawBlock !== 'object') continue
          const block = rawBlock as Record<string, unknown>
          if (block.type !== 'tool_result') continue
          const toolUseId =
            typeof block.tool_use_id === 'string'
              ? block.tool_use_id
              : `tool-result-${Date.now()}`
          const toolName = toolNamesById.get(toolUseId) ?? 'tool'
          const isError = block.is_error === true
          const rawOutput = extractRawToolResultText(block.content)
          const summary = summarizeJson(rawOutput, 1200)
          const proposal = !isError
            ? parseAssistantProposal(rawOutput)
            : undefined
          events.push({
            type: 'tool_call',
            runId,
            itemId: toolUseId,
            server: 'tuck',
            toolName,
            status: isError ? 'error' : 'completed',
            outputSummary: isError ? undefined : summary,
            error: isError ? (summary ?? 'Tool execution error') : undefined,
            ...(proposal ? { proposal } : {}),
          })
        }
        return events
      }

      if (msgType === 'result') {
        maybeEmitSession(msg.session_id, events)
        completed = true
        const subtype = typeof msg.subtype === 'string' ? msg.subtype : ''
        const isError =
          msg.is_error === true || subtype.startsWith('error')

        if (isError) {
          const errorsArr = Array.isArray(msg.errors)
            ? msg.errors.filter((e): e is string => typeof e === 'string')
            : []
          const errorText =
            errorsArr.join('; ') ||
            (typeof msg.result === 'string' && msg.result.trim()) ||
            'Claude Code turn failed'
          events.push({
            type: 'turn_failed',
            runId,
            error: errorText,
          })
          return events
        }

        if (
          !hasEmittedMessage &&
          typeof msg.result === 'string' &&
          msg.result.trim()
        ) {
          hasEmittedMessage = true
          events.push({
            type: 'message',
            runId,
            itemId: `claude-result-${runId}`,
            text: msg.result,
            done: true,
          })
        }

        const usageRaw =
          msg.usage && typeof msg.usage === 'object'
            ? (msg.usage as Record<string, unknown>)
            : null
        events.push({
          type: 'turn_completed',
          runId,
          sessionId:
            typeof msg.session_id === 'string' ? msg.session_id : sessionId,
          usage: usageRaw
            ? {
                inputTokens:
                  typeof usageRaw.input_tokens === 'number'
                    ? usageRaw.input_tokens
                    : undefined,
                outputTokens:
                  typeof usageRaw.output_tokens === 'number'
                    ? usageRaw.output_tokens
                    : undefined,
              }
            : undefined,
        })
        return events
      }

      return events
    },
  }
}

interface ActiveClaudeRun {
  runId: string
  proc: ChildProcessWithoutNullStreams
  aborted: boolean
  settled: boolean
  cleanup: () => void
  finish: () => void
  emit: (event: AssistantStreamEvent) => void
}

export function createClaudeCliDriver(
  options: CreateClaudeCliDriverOptions,
): ClaudeDriver {
  const sandboxDir = path.join(os.tmpdir(), 'tuck-agent-sandbox')
  const activeRuns = new Map<string, ActiveClaudeRun>()
  let cachedStatus: AgentProviderStatus | null = null
  let statusInFlight: Promise<AgentProviderStatus> | null = null

  function ensureSandboxDir() {
    fs.mkdirSync(sandboxDir, { recursive: true, mode: 0o700 })
    return sandboxDir
  }

  function interruptRun(runId: string) {
    const active = activeRuns.get(runId)
    if (!active || active.settled) return
    active.aborted = true
    active.settled = true
    activeRuns.delete(runId)

    try {
      active.proc.kill('SIGTERM')
    } catch {
      // ignore
    }

    const killTimer = setTimeout(() => {
      try {
        if (!active.proc.killed) {
          active.proc.kill('SIGKILL')
        }
      } catch {
        // ignore
      }
    }, 2000)
    killTimer.unref()

    active.cleanup()
    active.emit({ type: 'turn_aborted', runId })
    active.finish()
  }

  return {
    async checkStatus(statusOptions?: AssistantStatusOptions) {
      if (!statusOptions?.forceRefresh && cachedStatus?.available) {
        return cachedStatus
      }
      if (statusOptions?.forceRefresh) {
        cachedStatus = null
      }
      if (statusInFlight) {
        return await statusInFlight
      }

      statusInFlight = (async (): Promise<AgentProviderStatus> => {
        const customPath = options.getCustomBinaryPath?.()?.trim() || undefined
        const cliPath = findClaudeBinary({ customPath })
        const isCustomBinary = Boolean(customPath && cliPath === customPath)
        if (!cliPath) {
          return {
            provider: 'claude',
            available: false,
            authenticated: false,
            transport: 'cli-stream',
            isCustomBinary: false,
            models: [],
            error:
              'Claude Code CLI לא נמצא במחשב. התקינו את Claude Code והתחברו עם חשבון Claude שלכם.',
          }
        }

        const childEnv = buildClaudeSubprocessEnv(cliPath)
        const useShell = needsWindowsShell(cliPath)
        let cliVersion: string | undefined

        try {
          const { stdout } = await execFileAsync(cliPath, ['--version'], {
            timeout: 5000,
            env: childEnv,
            shell: useShell,
          })
          cliVersion = stdout.trim()
        } catch (err) {
          return {
            provider: 'claude',
            available: false,
            authenticated: false,
            transport: 'cli-stream',
            cliPath,
            binaryPath: cliPath,
            isCustomBinary,
            models: [],
            error: err instanceof Error ? err.message : String(err),
          }
        }

        let authenticated = false
        let accountSummary: string | undefined

        try {
          const { stdout, stderr } = await execFileAsync(
            cliPath,
            ['auth', 'status'],
            {
              timeout: 5000,
              env: childEnv,
              shell: useShell,
            },
          )
          const parsed = parseClaudeAuthStatusOutput(stdout || stderr)
          if (parsed) {
            authenticated = parsed.authenticated
            accountSummary = parsed.accountSummary
          } else {
            // Command succeeded cleanly with exit code 0
            authenticated = true
            accountSummary = 'Claude Subscription'
          }
        } catch (err) {
          const errObj = err as { stdout?: string; stderr?: string }
          const combined = `${errObj.stdout ?? ''}\n${errObj.stderr ?? ''}`
          const parsed = parseClaudeAuthStatusOutput(combined)
          if (parsed) {
            authenticated = parsed.authenticated
            accountSummary = parsed.accountSummary
          } else {
            authenticated = false
          }
        }

        const result: AgentProviderStatus = {
          provider: 'claude',
          available: authenticated,
          authenticated,
          transport: 'cli-stream',
          cliPath,
          binaryPath: cliPath,
          isCustomBinary,
          cliVersion,
          accountSummary,
          models: authenticated ? CLAUDE_DEFAULT_MODELS : [],
          error: authenticated
            ? undefined
            : 'Claude Code מותקן אך אינו מחובר. הריצו claude login בטרמינל.',
        }
        if (result.available) {
          cachedStatus = result
        }
        return result
      })().finally(() => {
        statusInFlight = null
      })

      return await statusInFlight
    },

    async runTurn(input: AssistantSendInput, emit) {
      const customPath = options.getCustomBinaryPath?.()?.trim() || undefined
      const cliPath = findClaudeBinary({ customPath })
      if (!cliPath) {
        emit({
          type: 'turn_failed',
          runId: input.runId,
          error:
            'Claude Code CLI לא נמצא במחשב. התקינו את Claude Code והתחברו עם חשבון Claude שלכם.',
        })
        return
      }

      const cwd = ensureSandboxDir()
      const mcpConfig = buildClaudeMcpConfig(options)
      const tempConfig = writeTempMcpConfig(mcpConfig)
      const promptText = buildTurnPromptText(input.prompt, input.viewContext)
      const args = buildClaudeArgs({
        prompt: promptText,
        mcpConfigPath: tempConfig.filePath,
        sessionId: input.sessionId,
        model: input.model,
      })
      const childEnv = buildClaudeSubprocessEnv(cliPath)

      await new Promise<void>((resolve) => {
        const proc = spawn(cliPath, args, {
          cwd,
          env: childEnv,
          stdio: ['pipe', 'pipe', 'pipe'],
          shell: needsWindowsShell(cliPath),
        })
        proc.stdin.end()

        const parser = createClaudeStreamParser(input.runId)
        const stderrTail: Array<string> = []

        const active: ActiveClaudeRun = {
          runId: input.runId,
          proc,
          aborted: false,
          settled: false,
          cleanup: tempConfig.cleanup,
          finish: resolve,
          emit,
        }
        activeRuns.set(input.runId, active)

        const rl = readline.createInterface({
          input: proc.stdout,
          crlfDelay: Infinity,
        })

        function settle(terminalEvent?: AssistantStreamEvent) {
          if (active.settled) return
          active.settled = true
          activeRuns.delete(input.runId)
          rl.close()
          tempConfig.cleanup()
          if (terminalEvent) {
            emit(terminalEvent)
          }
          resolve()
        }

        rl.on('line', (line) => {
          if (active.settled || active.aborted) return
          const events = parser.feedLine(line)
          for (const ev of events) {
            if (active.settled || active.aborted) break
            if (
              ev.type === 'turn_completed' ||
              ev.type === 'turn_failed' ||
              ev.type === 'turn_aborted'
            ) {
              settle(ev)
              return
            }
            emit(ev)
          }
        })

        proc.stderr.on('data', (chunk: Buffer) => {
          stderrTail.push(chunk.toString('utf8'))
          if (stderrTail.length > 20) stderrTail.shift()
        })

        proc.on('error', (err) => {
          if (active.aborted || active.settled) return
          settle({
            type: 'turn_failed',
            runId: input.runId,
            error: err.message,
          })
        })

        proc.on('exit', (code) => {
          if (active.aborted || active.settled) {
            tempConfig.cleanup()
            return
          }
          if (parser.hasCompleted()) {
            settle()
            return
          }
          if (code === 0) {
            settle({
              type: 'turn_completed',
              runId: input.runId,
              sessionId: parser.getSessionId(),
            })
            return
          }
          const detail = stderrTail.join('').trim()
          settle({
            type: 'turn_failed',
            runId: input.runId,
            error:
              detail || `Claude Code exited unexpectedly (code ${code ?? 'unknown'})`,
          })
        })
      })
    },

    abort: interruptRun,
    interrupt: interruptRun,

    async deleteSession(_sessionId: string) {
      // Claude Code CLI sessions are stored locally by Claude CLI; no remote delete RPC needed.
    },

    dispose() {
      for (const runId of [...activeRuns.keys()]) {
        interruptRun(runId)
      }
      cachedStatus = null
      statusInFlight = null
    },
  }
}
