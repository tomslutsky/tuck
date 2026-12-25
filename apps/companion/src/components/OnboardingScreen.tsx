import { KeyRound, Laptop, ShieldCheck, WalletCards } from 'lucide-react'
import { ConnectFamFin } from '~/components/ConnectFamFin'
import { Card, CardContent } from '~/components/ui/card'
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
} from '~/components/ui/item'

const PROMISES = [
  {
    icon: ShieldCheck,
    text: 'סיסמאות הבנק נשמרות בצורה מוצפנת במחשב בלבד ולא יוצאות ממנו.',
  },
  {
    icon: Laptop,
    text: 'האיסוף מהבנקים מתבצע כאן, על המחשב הזה.',
  },
  {
    icon: KeyRound,
    text: 'המחשב מקבל מפתח ייעודי שאפשר לבטל בכל רגע.',
  },
] as const

export function OnboardingScreen() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 px-6 py-12">
      <div className="flex w-full max-w-sm flex-col gap-8">
        <div className="flex flex-col items-center gap-4 text-center">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
            <WalletCards className="size-7" aria-hidden />
          </span>
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              חיבור המחשב ל־FamFin
            </h1>
            <p className="text-sm/relaxed text-balance text-muted-foreground">
              אחרי חיבור קצר, המחשב הזה יוכל לסנכרן את חשבונות הבנק וכרטיסי
              האשראי שלכם.
            </p>
          </div>
        </div>

        <Card>
          <CardContent className="flex flex-col gap-3">
            <p className="text-center text-sm text-muted-foreground">
              אם אתם כבר מחוברים ל־FamFin בדפדפן, נשאר רק לאשר.
            </p>
            <ConnectFamFin />
          </CardContent>
        </Card>

        <ItemGroup className="gap-1">
          {PROMISES.map(({ icon: Icon, text }) => (
            <Item key={text} size="xs">
              <ItemMedia variant="icon" className="text-muted-foreground">
                <Icon aria-hidden />
              </ItemMedia>
              <ItemContent>
                <ItemDescription>{text}</ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      </div>
    </div>
  )
}
