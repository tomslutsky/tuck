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

export interface AssistantStatus {
  available: boolean
  driver: 'codex'
  transport: 'app-server'
  cliPath?: string
  cliVersion?: string
  accountSummary?: string
  models: Array<AssistantModelOption>
  error?: string
}

export interface AssistantSendInput {
  runId: string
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
