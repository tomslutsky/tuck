import type { Id } from './_generated/dataModel'
import type { MutationCtx, QueryCtx } from './_generated/server'

export async function getHouseholdIdForUser(
  ctx: QueryCtx | MutationCtx,
  userId: Id<'users'>,
): Promise<Id<'households'> | null> {
  const membership = await ctx.db
    .query('householdMembers')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .first()
  return membership?.householdId ?? null
}

export async function ensureHouseholdForUser(
  ctx: MutationCtx,
  userId: Id<'users'>,
): Promise<Id<'households'>> {
  const existing = await getHouseholdIdForUser(ctx, userId)
  if (existing) return existing

  const now = Date.now()
  const householdId = await ctx.db.insert('households', {
    name: 'משק הבית שלי',
    createdBy: userId,
    createdAt: now,
  })
  await ctx.db.insert('householdMembers', {
    householdId,
    userId,
    role: 'owner',
    joinedAt: now,
  })
  return householdId
}
