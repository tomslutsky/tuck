import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Lock, ShieldCheck } from 'lucide-react'
import { ConnectionForm } from '~/components/ConnectionForm'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import {
  configStatusQueryOptions,
  isElectronBridgeAvailable,
} from '~/lib/collectorClient'

export function SettingsPage() {
  const bridgeAvailable = isElectronBridgeAvailable()
  const configQuery = useQuery({
    ...configStatusQueryOptions(),
    enabled: bridgeAvailable,
  })

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">הגדרות חיבור</h1>
          <p className="text-sm text-muted-foreground">
            ניהול כתובת השרת ואסימון ההזנה השמורים ב־macOS Keychain.
          </p>
        </div>

        <Link to="/">
          <Button variant="outline" size="sm">
            <ArrowRight data-icon="inline-start" />
            חזרה ללוח הסנכרון
          </Button>
        </Link>
      </div>

      <ConnectionForm
        key={configQuery.data?.ingestUrl ?? 'empty'}
        currentUrl={configQuery.data?.ingestUrl ?? null}
        hasToken={Boolean(configQuery.data?.hasIngestToken)}
        disabled={!bridgeAvailable}
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <ShieldCheck className="size-4 text-primary" aria-hidden />
            עקרונות אבטחה מקומיים
          </CardTitle>
          <CardDescription>
            כיצד אפליקציית הסנכרון שומרת על הפרטיות שלכם.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
            <li className="flex items-start gap-2">
              <Lock className="mt-1 size-3.5 shrink-0 text-primary" aria-hidden />
              <span>
                פרטי ההתחברות לבנקים ואסימון ה־Ingest נשמרים ב־macOS Keychain
                בלבד ואינם נחשפים לתהליך התצוגה.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Lock className="mt-1 size-3.5 shrink-0 text-primary" aria-hidden />
              <span>
                האיסוף מתבצע מקומית מהמחשב שלכם בלבד; רק הנתונים הפיננסיים
                המסוננים מועלים בחיבור HTTPS מאובטח ל־FamFin.
              </span>
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}
