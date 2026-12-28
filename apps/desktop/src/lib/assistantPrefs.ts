import type {
  AgentProvider,
  AgentProviderPreference,
  AssistantEffort,
  AssistantModelOption,
  AssistantStatus,
} from '../../electron/ipc.ts'

export interface AssistantPreferences {
  /** 'auto' or undefined means pick the system-recommended available provider. */
  preferredProvider?: AgentProviderPreference
  /** Empty string or undefined means "use system recommendation (provider catalog default)". */
  defaultModel?: string
  /** Undefined means "use system recommendation (low — fast & accurate for financial Q&A)". */
  defaultEffort?: AssistantEffort
}

export const SYSTEM_SUGGESTED_EFFORT: AssistantEffort = 'low'

const PREFS_STORAGE_KEY = 'famfin.assistant.prefs.v1'
const PREFS_EVENT_NAME = 'famfin:assistant-prefs-changed'

export function getProviderLabel(provider: AgentProvider): string {
  return provider === 'claude' ? 'Claude Code' : 'Codex'
}

export function loadAssistantPreferences(): AssistantPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const preferredProvider =
      parsed.preferredProvider === 'auto' ||
      parsed.preferredProvider === 'codex' ||
      parsed.preferredProvider === 'claude'
        ? parsed.preferredProvider
        : undefined
    const defaultModel =
      typeof parsed.defaultModel === 'string' && parsed.defaultModel.trim()
        ? parsed.defaultModel.trim()
        : undefined
    const defaultEffort =
      parsed.defaultEffort === 'low' ||
      parsed.defaultEffort === 'medium' ||
      parsed.defaultEffort === 'high'
        ? parsed.defaultEffort
        : undefined
    return { preferredProvider, defaultModel, defaultEffort }
  } catch {
    return {}
  }
}

export function saveAssistantPreferences(prefs: AssistantPreferences) {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs))
    window.dispatchEvent(new CustomEvent(PREFS_EVENT_NAME, { detail: prefs }))
  } catch {
    // ignore storage errors
  }
}

export function subscribeAssistantPreferences(
  cb: (prefs: AssistantPreferences) => void,
) {
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<AssistantPreferences>).detail
    cb(detail ?? loadAssistantPreferences())
  }
  window.addEventListener(PREFS_EVENT_NAME, handler)
  return () => {
    window.removeEventListener(PREFS_EVENT_NAME, handler)
  }
}

export function resolveActiveProvider(
  status: AssistantStatus | null,
  prefs: AssistantPreferences,
): AgentProvider | null {
  if (!status) return null
  const preferred = prefs.preferredProvider
  if (
    preferred &&
    preferred !== 'auto' &&
    status.providers[preferred].available
  ) {
    return preferred
  }
  if (status.recommendedProvider && status.providers[status.recommendedProvider].available) {
    return status.recommendedProvider
  }
  if (status.providers.codex.available) return 'codex'
  if (status.providers.claude.available) return 'claude'
  return null
}

export function getActiveProviderModels(
  status: AssistantStatus | null,
  prefs: AssistantPreferences,
): Array<AssistantModelOption> {
  if (!status) return []
  const active = resolveActiveProvider(status, prefs)
  if (active) {
    return status.providers[active].models
  }
  return status.models
}

export function getSystemSuggestedModel(
  models: Array<AssistantModelOption>,
): AssistantModelOption | null {
  return models.find((m) => m.isDefault) ?? models[0] ?? null
}

export function resolveDefaultModelId(
  models: Array<AssistantModelOption>,
  prefs: AssistantPreferences,
): string {
  if (prefs.defaultModel && models.some((m) => m.id === prefs.defaultModel)) {
    return prefs.defaultModel
  }
  return getSystemSuggestedModel(models)?.id ?? ''
}

export function resolveDefaultEffort(
  prefs: AssistantPreferences,
): AssistantEffort {
  return prefs.defaultEffort ?? SYSTEM_SUGGESTED_EFFORT
}
