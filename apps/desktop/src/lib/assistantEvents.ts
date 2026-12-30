export const OPEN_ASSISTANT_EVENT = 'tuck:open-assistant'

export interface OpenAssistantEventDetail {
  prompt: string
}

export function openAssistantWithPrompt(prompt: string) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<OpenAssistantEventDetail>(OPEN_ASSISTANT_EVENT, {
      detail: { prompt },
    }),
  )
}
