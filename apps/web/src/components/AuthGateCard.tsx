import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from '@convex-dev/auth/methods/username-password/react'
import { AlertCircle, LockKeyhole, WalletCards } from 'lucide-react'
import { z } from 'zod'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { Spinner } from '~/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs'
import { api } from '../../../../convex/_generated/api'

const credentialsSchema = z.object({
  username: z.string().trim().min(3, 'שם המשתמש חייב להכיל לפחות 3 תווים'),
  password: z.string().min(8, 'הסיסמה חייבת להכיל לפחות 8 תווים'),
})

export function AuthGateCard() {
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn')
  const [authError, setAuthError] = useState<string | null>(null)

  const { signIn, pending: signingIn } = useSignInWithUsernamePassword(api.auth)
  const { signUp, pending: signingUp } = useSignUpWithUsernamePassword(api.auth)
  const isSubmitting = signingIn || signingUp

  const form = useForm({
    defaultValues: {
      username: '',
      password: '',
    },
    validators: {
      onSubmit: credentialsSchema,
    },
    onSubmit: async ({ value }) => {
      setAuthError(null)
      const username = value.username.trim()

      if (mode === 'signUp') {
        const result = await signUp({ username, password: value.password })
        if (result.status === 'complete') return

        setAuthError(() => {
          switch (result.userError.error) {
            case 'USERNAME_TAKEN':
              return 'שם המשתמש הזה כבר תפוס.'
            case 'USERNAME_TOO_SHORT':
              return `שם המשתמש חייב להכיל לפחות ${result.userError.minimumLength} תווים.`
            case 'USERNAME_TOO_LONG':
              return `שם המשתמש יכול להכיל עד ${result.userError.maximumLength} תווים.`
            case 'USERNAME_HAS_SURROUNDING_WHITESPACE':
              return 'שם המשתמש לא יכול להתחיל או להסתיים ברווח.'
            case 'USERNAME_HAS_INVALID_CHARACTERS':
              return 'שם המשתמש מכיל תווים שאינם מותרים.'
            case 'PASSWORD_TOO_SHORT':
              return `הסיסמה חייבת להכיל לפחות ${result.userError.minimumLength} תווים.`
            case 'PASSWORD_TOO_LONG':
              return `הסיסמה יכולה להכיל עד ${result.userError.maximumLength} תווים.`
            case 'PASSWORD_HAS_SURROUNDING_WHITESPACE':
              return 'הסיסמה לא יכולה להתחיל או להסתיים ברווח.'
            case 'PASSWORD_TOO_COMMON':
              return 'הסיסמה שנבחרה נפוצה מדי. בחרו סיסמה חזקה יותר.'
            case 'OTHER_ERROR':
              console.error('Sign-up failed:', result.userError.cause)
              return 'אירעה שגיאה ביצירת החשבון. נסו שוב.'
            default: {
              const exhaustive: never = result.userError
              console.error('Sign-up failed:', exhaustive)
              return 'אירעה שגיאה ביצירת החשבון. נסו שוב.'
            }
          }
        })
        return
      }

      const result = await signIn({ username, password: value.password })
      if (result.status === 'complete') return

      setAuthError(() => {
        switch (result.userError.error) {
          case 'USER_NOT_FOUND':
          case 'INVALID_CREDENTIALS':
            return 'שם משתמש או סיסמה שגויים.'
          case 'PASSWORD_TOO_SHORT':
            return `הסיסמה חייבת להכיל לפחות ${result.userError.minimumLength} תווים.`
          case 'PASSWORD_TOO_LONG':
            return `הסיסמה יכולה להכיל עד ${result.userError.maximumLength} תווים.`
          case 'PASSWORD_HAS_SURROUNDING_WHITESPACE':
            return 'הסיסמה לא יכולה להתחיל או להסתיים ברווח.'
          case 'RATE_LIMITED':
            return `יותר מדי ניסיונות התחברות. נסו שוב בעוד ${Math.max(1, Math.ceil(result.userError.retryAfterMs / 1000))} שניות.`
          case 'OTHER_ERROR':
            console.error('Sign-in failed:', result.userError.cause)
            return 'אירעה שגיאה בהתחברות. נסו שוב.'
          default: {
            const exhaustive: never = result.userError
            console.error('Sign-in failed:', exhaustive)
            return 'אירעה שגיאה בהתחברות. נסו שוב.'
          }
        }
      })
    },
  })

  return (
    <div className="min-h-svh bg-muted/30">
      <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-8 px-4 py-12">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <WalletCards className="size-5" />
          </div>
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              FamFin
            </h1>
            <p className="text-sm text-muted-foreground">
              ניהול משק בית — גישה מאובטחת לחשבונות ולתנועות המותאמות.
            </p>
          </div>
        </div>

        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <LockKeyhole className="size-4 text-primary" />
              גישה למשק הבית
            </CardTitle>
            <CardDescription>
              הנתונים הפיננסיים זמינים רק לאחר התחברות מאומתת.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <Tabs
              value={mode}
              onValueChange={(next) => {
                if (next === 'signIn' || next === 'signUp') {
                  setMode(next)
                  setAuthError(null)
                }
              }}
              className="flex flex-col gap-5"
            >
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="signIn">התחברות</TabsTrigger>
                <TabsTrigger value="signUp">יצירת חשבון</TabsTrigger>
              </TabsList>

              <TabsContent value={mode} className="mt-0">
                <form
                  id="famfin-auth-form"
                  className="flex flex-col gap-4"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void form.handleSubmit()
                  }}
                >
                  {authError && (
                    <Alert variant="destructive">
                      <AlertCircle />
                      <AlertTitle>לא ניתן להשלים את הפעולה</AlertTitle>
                      <AlertDescription>{authError}</AlertDescription>
                    </Alert>
                  )}

                  <FieldGroup>
                    <form.Field
                      name="username"
                      children={(field) => {
                        const isInvalid =
                          field.state.meta.isTouched &&
                          !field.state.meta.isValid
                        return (
                          <Field data-invalid={isInvalid || undefined}>
                            <FieldLabel htmlFor={field.name}>
                              שם משתמש
                            </FieldLabel>
                            <Input
                              id={field.name}
                              name={field.name}
                              dir="ltr"
                              autoComplete="username"
                              placeholder="tom"
                              value={field.state.value}
                              onBlur={field.handleBlur}
                              onChange={(e) =>
                                field.handleChange(e.target.value)
                              }
                              aria-invalid={isInvalid || undefined}
                              disabled={isSubmitting}
                            />
                            {isInvalid && (
                              <FieldError errors={field.state.meta.errors} />
                            )}
                          </Field>
                        )
                      }}
                    />

                    <form.Field
                      name="password"
                      children={(field) => {
                        const isInvalid =
                          field.state.meta.isTouched &&
                          !field.state.meta.isValid
                        return (
                          <Field data-invalid={isInvalid || undefined}>
                            <FieldLabel htmlFor={field.name}>סיסמה</FieldLabel>
                            <Input
                              id={field.name}
                              name={field.name}
                              type="password"
                              dir="ltr"
                              autoComplete={
                                mode === 'signUp'
                                  ? 'new-password'
                                  : 'current-password'
                              }
                              value={field.state.value}
                              onBlur={field.handleBlur}
                              onChange={(e) =>
                                field.handleChange(e.target.value)
                              }
                              aria-invalid={isInvalid || undefined}
                              disabled={isSubmitting}
                            />
                            {mode === 'signUp' && (
                              <FieldDescription>
                                לפחות 8 תווים. מומלץ להשתמש בסיסמה ייחודית.
                              </FieldDescription>
                            )}
                            {isInvalid && (
                              <FieldError errors={field.state.meta.errors} />
                            )}
                          </Field>
                        )
                      }}
                    />
                  </FieldGroup>
                </form>
              </TabsContent>
            </Tabs>
          </CardContent>

          <CardFooter>
            <Button
              type="submit"
              form="famfin-auth-form"
              className="w-full"
              disabled={isSubmitting}
            >
              {isSubmitting && <Spinner data-icon="inline-start" />}
              {mode === 'signUp' ? 'יצירת חשבון והתחברות' : 'התחברות'}
            </Button>
          </CardFooter>
        </Card>
      </main>
    </div>
  )
}
