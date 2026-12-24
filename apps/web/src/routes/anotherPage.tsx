import { useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useAction } from 'convex/react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { convexQuery } from '@convex-dev/react-query'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import { api } from '../../../../convex/_generated/api'

export const Route = createFileRoute('/anotherPage')({ component: AnotherPage })

function AnotherPage() {
  const callMyAction = useAction(api.myFunctions.myAction)
  const { data } = useSuspenseQuery(
    convexQuery(api.myFunctions.listNumbers, { count: 10 }),
  )
  const [status, setStatus] = useState<'idle' | 'pending' | 'error'>('idle')

  async function addRandomNumber() {
    setStatus('pending')
    try {
      await callMyAction({ first: Math.round(Math.random() * 100) })
      setStatus('idle')
    } catch {
      setStatus('error')
    }
  }

  return (
    <main className="grid min-h-svh place-items-center bg-muted/50 p-5">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>
            <h1>בדיקת פעולה ב־Convex</h1>
          </CardTitle>
          <CardDescription>
            הפעולה תוסיף מספר אקראי לרשימה בעמוד הראשי.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <output className="break-words">
            {data.numbers.length ? (
              <bdi dir="ltr">{data.numbers.join(', ')}</bdi>
            ) : (
              'עוד אין מספרים'
            )}
          </output>
          {status === 'error' && <p role="alert">הפעולה נכשלה. נסו שוב.</p>}
        </CardContent>
        <CardFooter className="flex-wrap justify-between gap-2">
          <Button onClick={addRandomNumber} disabled={status === 'pending'}>
            הוספת מספר אקראי
          </Button>
          <Link to="/" className="underline-offset-4 hover:underline">
            חזרה לעמוד הראשי
          </Link>
        </CardFooter>
      </Card>
    </main>
  )
}
