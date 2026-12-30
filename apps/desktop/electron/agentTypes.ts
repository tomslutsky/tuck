import type { AssistantProposal } from '@famfin/shared'

export type AgentProvider = 'codex' | 'claude'

export type AgentProviderPreference = 'auto' | AgentProvider

export type AssistantEffort = 'low' | 'medium' | 'high'

export interface AssistantModelOption {
  id: string
  displayName: string
  description?: string
  defaultEffort?: AssistantEffort
  isDefault?: boolean
}

export interface AssistantViewContext {
  pathname: string
  pageLabel: string
  activeMonth?: string
}

export interface AgentProviderStatus {
  provider: AgentProvider
  available: boolean
  authenticated: boolean
  transport: 'app-server' | 'cli-stream'
  cliPath?: string
  binaryPath?: string
  isCustomBinary?: boolean
  cliVersion?: string
  accountSummary?: string
  models: Array<AssistantModelOption>
  error?: string
}

export interface AssistantStatus {
  available: boolean
  driver: AgentProvider
  transport: 'app-server' | 'cli-stream'
  cliPath?: string
  cliVersion?: string
  accountSummary?: string
  models: Array<AssistantModelOption>
  error?: string
  recommendedProvider?: AgentProvider
  providers: Record<AgentProvider, AgentProviderStatus>
}

export interface BrowserStatus {
  found: boolean
  name?: string
  path?: string
  isCustom?: boolean
}

export interface BackupAutoEntry {
  fileName: string
  path: string
  kind: 'pre-migration' | 'pre-restore'
  sizeBytes: number
  modifiedAt: number
}

export interface BackupInfo {
  dbPath: string
  dbSizeBytes: number
  autoBackups: Array<BackupAutoEntry>
}

export interface BackupExportResult {
  cancelled: boolean
  path?: string
  sizeBytes?: number
}

export interface BackupRestoreSummary {
  accounts: number
  transactions: number
  brokerageAccounts: number
  equityGrants: number
  pensionAccounts: number
}

export interface BackupRestoreResult {
  cancelled: boolean
  restoredFrom?: string
  safetyBackupPath?: string
  summary?: BackupRestoreSummary
}

export interface AppUpdateInfo {
  currentVersion: string
  latestVersion: string | null
  updateAvailable: boolean
  releaseUrl: string | null
  downloadUrl: string | null
  zipUrl: string | null
  zipFileName: string | null
  checksumsUrl: string | null
  canInstallOta: boolean
  releaseName: string | null
  releaseNotes: string | null
  publishedAt: string | null
  checkedAt: number
  error?: string
}

export interface AppUpdateProgress {
  stage: 'downloading' | 'verifying' | 'extracting' | 'installing' | 'error'
  percent?: number
  message: string
}

export interface RelayStatus {
  configured: boolean
  relayUrl: string | null
  hasToken: boolean
  autoPublish: boolean
  lastPublishedAt: number | null
  lastError: string | null
  canDeployCloudflare: boolean
  hasCloudflareLocalConfig: boolean
}

export interface RelayHealthResult {
  ok: boolean
  hasSnapshot: boolean
  generatedAt: string | null
  latencyMs: number
  checkedAt: number
  error?: string
}

export interface RelayDeployInput {
  workerName?: string
  passphrase?: string
  redeploy?: boolean
}

export interface RelayDeployStep {
  step: 'auth' | 'kv' | 'deploy' | 'secrets' | 'publish'
  message: string
}

export interface RelayDeployResult {
  status: RelayStatus
  health: RelayHealthResult
  mcpUrl: string
  passphrase?: string
}

export interface RelaySaveConfigInput {
  relayUrl: string
  publishToken?: string
  autoPublish: boolean
}

export interface AssistantStatusOptions {
  forceRefresh?: boolean
}

export interface AssistantSendInput {
  runId: string
  provider?: AgentProvider
  sessionId?: string
  prompt: string
  viewContext?: AssistantViewContext
  effort?: AssistantEffort
  model?: string
}

export type AssistantStreamEvent =
  | {
      type: 'session_started'
      runId: string
      sessionId: string
    }
  | {
      type: 'reasoning_delta'
      runId: string
      itemId: string
      delta: string
    }
  | {
      type: 'reasoning'
      runId: string
      itemId: string
      text: string
      done: boolean
    }
  | {
      type: 'tool_call'
      runId: string
      itemId: string
      server: string
      toolName: string
      status: 'running' | 'completed' | 'error'
      argsSummary?: string
      outputSummary?: string
      error?: string
      proposal?: AssistantProposal
    }
  | {
      type: 'message_delta'
      runId: string
      itemId: string
      delta: string
    }
  | {
      type: 'message'
      runId: string
      itemId: string
      text: string
      phase?: string
      done: boolean
    }
  | {
      type: 'turn_completed'
      runId: string
      sessionId?: string
      usage?: {
        inputTokens?: number
        outputTokens?: number
      }
    }
  | {
      type: 'turn_failed'
      runId: string
      error: string
    }
  | {
      type: 'turn_aborted'
      runId: string
    }

export interface LocalAgentDriver {
  checkStatus: (options?: AssistantStatusOptions) => Promise<AgentProviderStatus>
  runTurn: (
    input: AssistantSendInput,
    emit: (event: AssistantStreamEvent) => void,
  ) => Promise<void>
  abort: (runId: string) => void
  deleteSession: (sessionId: string) => Promise<void>
  dispose: () => void
}
