import { getAuthUserId } from '@convex-dev/auth/server'
import { v } from 'convex/values'
import { components } from './_generated/api'
import { internalMutation, query } from './_generated/server'

export const createUser = internalMutation({
  args: {
    method: v.union(
      v.object({
        name: v.literal('usernamePassword'),
        profile: v.object({}),
      }),
    ),
  },
  returns: v.id('users'),
  handler: async (ctx) => {
    return await ctx.db.insert('users', {})
  },
})

export const currentUser = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      userId: v.id('users'),
      username: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx)
    if (!userId) return null

    const user = await ctx.db.get('users', userId)
    if (!user) return null

    const username = await ctx.runQuery(
      components.authUsername.public.getUsername,
      { userId },
    )

    return {
      userId,
      username: username ?? null,
    }
  },
})
