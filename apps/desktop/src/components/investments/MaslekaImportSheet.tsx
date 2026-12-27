import { useRef, useState } from 'react'
import { cn } from 'cn'
import { AlertCircle, CheckCircle2, FileUp, X } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '~/components/ui/sheet'
import { Spinner } from '~/components/ui/spinner'
import { useUploadMasleka } from '~/lib/trpc'
import type { UploadMaslekaResult } from '@famfin/backend'

interface SelectedXml {
  name: string
  size: number
  content: string
}

interface MaslekaImportSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function MaslekaImportSheet({
  open,
  onOpenChange,
}: MaslekaImportSheetProps) {
  const uploadMasleka = useUploadMasleka()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [files, setFiles] = useState<Array<SelectedXml>>([])
  const [isDragging, setIsDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<UploadMaslekaResult | null>(null)

  function reset() {
    setFiles([])
    setError(null)
    setReceipt(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  async function addFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return
    setError(null)
    setReceipt(null)
    const next: Array<SelectedXml> = []
    for (const file of Array.from(fileList)) {
      if (!file.name.toLowerCase().endsWith('.xml')) {
        setError('ניתן לייבא קובצי XML בלבד מתוך התיקייה שחולצה מהמסלקה.')
        continue
      }
      try {
        const content = await file.text()
        next.push({ name: file.name, size: file.size, content })
      } catch {
        setError(`לא הצלחנו לקרוא את הקובץ ${file.name}.`)
      }
    }
    if (next.length > 0) {
      setFiles((prev) => {
        const byName = new Map(prev.map((f) => [f.name, f]))
        for (const f of next) byName.set(f.name, f)
        return [...byName.values()]
      })
    }
  }

  async function handleSubmit() {
    if (files.length === 0) {
      setError('בחרו לפחות קובץ XML אחד מהמסלקה הפנסיונית.')
      return
    }
    setError(null)
    setReceipt(null)
    try {
      const result = await uploadMasleka.mutateAsync({
        files: files.map((f) => ({ name: f.name, content: f.content })),
      })
      setReceipt(result)
      setFiles([])
      if (fileInputRef.current) fileInputRef.current.value = ''
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'לא הצלחנו לקרוא את קובצי המסלקה. ודאו שאלו קובצי XML תקניים.',
      )
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) reset()
        onOpenChange(next)
      }}
    >
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-md">
        <SheetHeader className="border-b pe-12">
          <SheetTitle>ייבוא מהמסלקה הפנסיונית</SheetTitle>
          <SheetDescription>
            חלצו את קובץ ה־ZIP מ־SwiftNess וגררו לכאן את כל קובצי ה־XML בבת
            אחת. קליטה חוזרת מעדכנת יתרות בלי ליצור כפילויות.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>הייבוא לא הושלם</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {receipt && (
            <Alert>
              <CheckCircle2 />
              <AlertTitle>הנתונים מהמסלקה נקלטו</AlertTitle>
              <AlertDescription>
                עובדו {receipt.filesProcessed.toLocaleString('he-IL')} קבצים ·{' '}
                {receipt.inserted > 0 &&
                  `נוספו ${receipt.inserted.toLocaleString('he-IL')} חשבונות`}
                {receipt.inserted > 0 && receipt.updated > 0 && ' · '}
                {receipt.updated > 0 &&
                  `עודכנו ${receipt.updated.toLocaleString('he-IL')}`}
                {receipt.inserted === 0 &&
                  receipt.updated === 0 &&
                  `ללא שינוי (${receipt.unchanged.toLocaleString('he-IL')} חשבונות כבר מעודכנים)`}
                .
              </AlertDescription>
            </Alert>
          )}

          <div className="flex flex-col gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xml"
              multiple
              className="sr-only"
              onChange={(e) => void addFiles(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                setIsDragging(false)
                void addFiles(e.dataTransfer.files)
              }}
              className={cn(
                'flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center transition-colors',
                isDragging
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-muted/30 hover:bg-muted/50',
              )}
            >
              <FileUp className="size-6 text-muted-foreground" />
              <div className="text-sm font-medium text-foreground">
                גררו לכאן קובצי XML או לחצו לבחירה
              </div>
              <div className="text-xs text-muted-foreground">
                ניתן לבחור מספר קובצי XML במקביל מתוך תיקיית SwiftNess
              </div>
            </button>

            {files.length > 0 && (
              <div className="flex flex-col gap-1.5 rounded-lg border bg-card p-3">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    נבחרו {files.length.toLocaleString('he-IL')} קבצים
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={reset}
                  >
                    ניקוי
                  </Button>
                </div>
                <ul className="flex flex-col gap-1">
                  {files.map((f) => (
                    <li
                      key={f.name}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span dir="ltr" className="truncate font-mono">
                        {f.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                        <span className="tabular-nums">
                          {Math.max(1, Math.round(f.size / 1024))} KB
                        </span>
                        <button
                          type="button"
                          aria-label={`הסרת ${f.name}`}
                          onClick={() =>
                            setFiles((prev) =>
                              prev.filter((item) => item.name !== f.name),
                            )
                          }
                          className="rounded p-0.5 hover:bg-muted"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        <SheetFooter className="border-t">
          <Button
            type="button"
            disabled={files.length === 0 || uploadMasleka.isPending}
            onClick={() => void handleSubmit()}
          >
            {uploadMasleka.isPending && <Spinner className="size-3.5" />}
            ייבוא מהמסלקה
          </Button>
          <SheetClose render={<Button variant="outline">סגירה</Button>} />
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
