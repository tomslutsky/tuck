import { randomUUID } from 'node:crypto'
import { households } from './schema.ts'
import type { BackendDatabase } from './db.ts'

export interface LocalHousehold {
  id: string
  name: string
  createdAt: number
  updatedAt: number
}

export function createHouseholdService(backendDb: BackendDatabase) {
  let cachedHouseholdId: string | null = null

  function ensureLocalHousehold(): LocalHousehold {
    const existing = backendDb.db.select().from(households).limit(1).get()
    if (existing) {
      cachedHouseholdId = existing.id
      return existing
    }

    const now = Date.now()
    const created: LocalHousehold = {
      id: randomUUID(),
      name: 'משק הבית שלי',
      createdAt: now,
      updatedAt: now,
    }
    backendDb.writeTransaction((db) => {
      db.insert(households).values(created).run()
    })
    cachedHouseholdId = created.id
    return created
  }

  function getHouseholdId(): string {
    if (cachedHouseholdId) return cachedHouseholdId
    return ensureLocalHousehold().id
  }

  return {
    ensureLocalHousehold,
    getHouseholdId,
  }
}

export type HouseholdService = ReturnType<typeof createHouseholdService>
