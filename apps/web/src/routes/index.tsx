import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { useMutation } from 'convex/react'
import { ArrowLeft, Plus, WalletCards } from 'lucide-react'
import { z } from 'zod'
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
  FieldError,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { api } from '../../../../convex/_generated/api'

export const Route = createFileRoute('/')({ component: Home })

const numberSchema = z.object({
  number: z.string().regex(/^[0-9]{1,6}$/, 'יש להזין מספר שלם בין 0 ל־999999'),
})

function Home() {
  const { data } = useSuspenseQuery(
    convexQuery(api.myFunctions.listNumbers, { count: 10 }),
  )
  const addNumber = useMutation(api.myFunctions.addNumber)
  const [failed, setFailed] = useState(false)
  const form = useForm({
    defaultValues: { number: '' },
    validators: { onSubmit: numberSchema },
    onSubmit: async ({ value, formApi }) => {
      setFailed(false)
      try {
        await addNumber({ value: Number(value.number) })
        formApi.reset()
      } catch {
        setFailed(true)
      }
    },
  })

  return (
    <main className="grid min-h-svh place-items-center bg-muted/50 p-5">
      <div className="flex w-full max-w-md flex-col gap-6">
        <h1
          dir="ltr"
          className="flex items-center justify-center gap-2 text-2xl font-semibold tracking-tight"
        >
          <WalletCards className="text-primary" aria-hidden />
          FamFin
        </h1>
        <Card>
          <CardHeader>
            <CardTitle>בדיקת החיבור ל־Convex</CardTitle>
            <CardDescription>
              הוסיפו מספר לדוגמה וראו את הרשימה מתעדכנת בכל חלון פתוח.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="flex items-start gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                void form.handleSubmit()
              }}
            >
              <FieldGroup>
                <form.Field name="number">
                  {(field) => {
                    const invalid =
                      field.state.meta.isTouched && !field.state.meta.isValid
                    return (
                      <Field data-invalid={invalid}>
                        <FieldLabel htmlFor={field.name} className="sr-only">
                          מספר לדוגמה
                        </FieldLabel>
                        <Input
                          id={field.name}
                          name={field.name}
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="מספר לדוגמה"
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(event) =>
                            field.handleChange(event.target.value)
                          }
                          aria-invalid={invalid}
                          aria-describedby={
                            invalid ? 'number-error' : undefined
                          }
                        />
                        {invalid && (
                          <FieldError
                            id="number-error"
                            errors={field.state.meta.errors}
                          />
                        )}
                      </Field>
                    )
                  }}
                </form.Field>
                {failed && <FieldError>השמירה נכשלה. נסו שוב.</FieldError>}
              </FieldGroup>
              <form.Subscribe selector={(state) => state.isSubmitting}>
                {(pending) => (
                  <Button type="submit" disabled={pending}>
                    <Plus data-icon="inline-start" />
                    {pending ? 'שומר…' : 'הוספה'}
                  </Button>
                )}
              </form.Subscribe>
            </form>
          </CardContent>
          <CardFooter className="flex-wrap justify-between gap-2">
            <output className="min-w-0 break-words">
              {data.numbers.length ? (
                <bdi dir="ltr">{data.numbers.join(', ')}</bdi>
              ) : (
                'עוד אין מספרים'
              )}
            </output>
            <Link
              to="/anotherPage"
              className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
            >
              בדיקת פעולה <ArrowLeft className="size-4" aria-hidden />
            </Link>
          </CardFooter>
        </Card>
      </div>
    </main>
  )
}
