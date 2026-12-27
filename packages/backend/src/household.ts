import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { households } from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'

export interface LocalHousehold {
  id: string
  name: string
  createdAt: number
  updatedAt: number
}

export const findLocalHousehold = defineQuery((ctx): LocalHousehold | null => {
  const existing = ctx.db.select().from(households).limit(1).get()
  return existing ?? null
})

export const getLocalHousehold = defineQuery((ctx): LocalHousehold => {
  const row = ctx.householdId
    ? ctx.db
        .select()
        .from(households)
        .where(eq(households.id, ctx.householdId))
        .get()
    : ctx.db.select().from(households).limit(1).get()

  if (!row) {
    throw new Error('Local household has not been initialized')
  }
  return row
})

export const ensureLocalHousehold = defineMutation((ctx): LocalHousehold => {
  const existing = ctx.db.select().from(households).limit(1).get()
  if (existing) {
    return existing
  }

  const now = Date.now()
  const created: LocalHousehold = {
    id: randomUUID(),
    name: 'משק הבית שלי',
    createdAt: now,
    updatedAt: now,
  }
  ctx.db.insert(households).values(created).run()
  return created
})
