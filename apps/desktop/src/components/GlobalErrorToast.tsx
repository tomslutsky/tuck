import { useEffect, useState } from 'react'
import { AlertCircle, X } from 'lucide-react'
import { Button } from '~/components/ui/button'

interface ErrorToastItem {
  id: number
  message: string
}

type ToastListener = (items: Array<ErrorToastItem>) => void

const AUTO_DISMISS_MS = 6000
const MAX_VISIBLE_TOASTS = 3

let nextToastId = 1
let toastItems: Array<ErrorToastItem> = []
const listeners = new Set<ToastListener>()
const dismissTimers = new Map<number, ReturnType<typeof setTimeout>>()

function notifyListeners() {
  const snapshot = [...toastItems]
  for (const listener of listeners) {
    listener(snapshot)
  }
}

export function dismissGlobalErrorToast(id: number) {
  const timer = dismissTimers.get(id)
  if (timer) {
    clearTimeout(timer)
    dismissTimers.delete(id)
  }
  const next = toastItems.filter((item) => item.id !== id)
  if (next.length !== toastItems.length) {
    toastItems = next
    notifyListeners()
  }
}

export function pushGlobalErrorToast(message: string) {
  const trimmed = message.trim()
  if (!trimmed) return

  // Avoid stacking duplicate identical messages simultaneously.
  const duplicate = toastItems.find((item) => item.message === trimmed)
  if (duplicate) {
    const existingTimer = dismissTimers.get(duplicate.id)
    if (existingTimer) clearTimeout(existingTimer)
    dismissTimers.set(
      duplicate.id,
      setTimeout(() => dismissGlobalErrorToast(duplicate.id), AUTO_DISMISS_MS),
    )
    return
  }

  const id = nextToastId++
  toastItems = [...toastItems.slice(-(MAX_VISIBLE_TOASTS - 1)), { id, message: trimmed }]
  notifyListeners()

  dismissTimers.set(
    id,
    setTimeout(() => dismissGlobalErrorToast(id), AUTO_DISMISS_MS),
  )
}

export function GlobalErrorToast() {
  const [items, setItems] = useState<Array<ErrorToastItem>>(() => [...toastItems])

  useEffect(() => {
    listeners.add(setItems)
    return () => {
      listeners.delete(setItems)
    }
  }, [])

  if (items.length === 0) return null

  return (
    <div
      dir="rtl"
      aria-live="assertive"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 sm:items-start sm:ps-6"
    >
      {items.map((item) => (
        <div
          key={item.id}
          role="alert"
          className="pointer-events-auto flex w-full max-w-md items-start gap-2.5 rounded-xl border border-destructive/30 bg-card px-3.5 py-3 text-sm text-card-foreground shadow-lg ring-1 ring-foreground/5"
        >
          <AlertCircle
            className="mt-0.5 size-4 shrink-0 text-destructive"
            aria-hidden
          />
          <p className="min-w-0 flex-1 leading-relaxed">{item.message}</p>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="-me-1 -mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
            aria-label="סגירת הודעת שגיאה"
            onClick={() => dismissGlobalErrorToast(item.id)}
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        </div>
      ))}
    </div>
  )
}
