import { getAuthUserId } from '@convex-dev/auth/server'
import { ConvexError, v } from 'convex/values'
import { z } from 'zod'
import { api, internal } from './_generated/api'
import {
  httpAction,
  internalMutation,
  mutation,
  query,
} from './_generated/server'
import { ensureHouseholdForUser, getHouseholdIdForUser } from './households'
import type { Id } from './_generated/dataModel'

const KEY_PREFIX_STR = 'ffk_'

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest('SHA-256', encoded)
  return bytesToHex(new Uint8Array(digest))
}

function generateRawApiKey(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return `${KEY_PREFIX_STR}${bytesToHex(bytes)}`
}

export const mintCompanionApiKeyForUser = internalMutation({
  args: {
    userId: v.id('users'),
    label: v.string(),
  },
  returns: v.object({
    apiKey: v.string(),
    keyPrefix: v.string(),
    householdId: v.id('households'),
    label: v.string(),
  }),
  handler: async (ctx, args) => {
    const householdId = await ensureHouseholdForUser(ctx, args.userId)
    const apiKey = generateRawApiKey()
    const tokenHash = await sha256Hex(apiKey)
    const keyPrefix = apiKey.slice(0, 12)
    const label = args.label.trim().slice(0, 80) || 'FamFin Companion'

    await ctx.db.insert('companionApiKeys', {
      householdId,
      userId: args.userId,
      label,
      keyPrefix,
      tokenHash,
      createdAt: Date.now(),
    })

    return {
      apiKey,
      keyPrefix,
      householdId,
      label,
    }
  },
})

export const verifyCompanionApiKey = internalMutation({
  args: {
    token: v.string(),
  },
  returns: v.union(
    v.null(),
    v.object({
      keyId: v.id('companionApiKeys'),
      householdId: v.id('households'),
      userId: v.id('users'),
    }),
  ),
  handler: async (ctx, args) => {
    if (!args.token.startsWith(KEY_PREFIX_STR)) {
      return null
    }
    const tokenHash = await sha256Hex(args.token)
    const key = await ctx.db
      .query('companionApiKeys')
      .withIndex('by_tokenHash', (q) => q.eq('tokenHash', tokenHash))
      .unique()

    if (!key || key.revokedAt !== undefined) {
      return null
    }

    await ctx.db.patch('companionApiKeys', key._id, {
      lastUsedAt: Date.now(),
    })

    return {
      keyId: key._id,
      householdId: key.householdId,
      userId: key.userId,
    }
  },
})

export const listCompanionApiKeys = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id('companionApiKeys'),
      label: v.string(),
      keyPrefix: v.string(),
      createdAt: v.number(),
      lastUsedAt: v.optional(v.number()),
      revokedAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx)
    if (!userId) throw new ConvexError('Unauthorized')
    const householdId = await getHouseholdIdForUser(ctx, userId)
    if (!householdId) return []

    const keys = await ctx.db
      .query('companionApiKeys')
      .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
      .collect()

    return keys
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((k) => ({
        _id: k._id,
        label: k.label,
        keyPrefix: k.keyPrefix,
        createdAt: k.createdAt,
        lastUsedAt: k.lastUsedAt,
        revokedAt: k.revokedAt,
      }))
  },
})

export const revokeCompanionApiKey = mutation({
  args: {
    keyId: v.id('companionApiKeys'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx)
    if (!userId) throw new ConvexError('Unauthorized')
    const householdId = await getHouseholdIdForUser(ctx, userId)
    if (!householdId) throw new ConvexError('Unauthorized')

    const existing = await ctx.db.get('companionApiKeys', args.keyId)
    if (!existing || existing.householdId !== householdId) {
      throw new ConvexError('Not found')
    }

    if (existing.revokedAt === undefined) {
      await ctx.db.patch('companionApiKeys', args.keyId, {
        revokedAt: Date.now(),
      })
    }
    return null
  },
})

const companionAuthBodySchema = z.strictObject({
  username: z.string().trim().min(1).max(128),
  password: z.string().min(1).max(256),
  deviceLabel: z.string().trim().min(1).max(80).optional(),
})

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

export const companionSignIn = httpAction(async (ctx, request) => {
  const contentType = request.headers.get('content-type') ?? ''
  if (contentType.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return jsonResponse({ error: 'Content-Type must be application/json' }, 415)
  }

  let parsedJson: unknown
  try {
    parsedJson = await request.json()
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400)
  }

  const parsed = companionAuthBodySchema.safeParse(parsedJson)
  if (!parsed.success) {
    return jsonResponse({ error: 'Invalid sign-in request' }, 400)
  }

  const signInResult = await ctx.runMutation(
    api.auth.signInWithUsernamePassword,
    {
      username: parsed.data.username,
      password: parsed.data.password,
    },
  )

  if (signInResult.status !== 'complete') {
    const status =
      signInResult.userError.error === 'RATE_LIMITED' ? 429 : 401
    return jsonResponse({ error: signInResult.userError.error }, status)
  }

  // Immediately sign out the short-lived web session since the companion uses
  // its own scoped, revocable API key instead.
  await ctx.runMutation(api.auth.signOut, {
    refreshToken: signInResult.tokens.refreshToken,
  })

  const minted = await ctx.runMutation(
    internal.companionKeys.mintCompanionApiKeyForUser,
    {
      userId: signInResult.tokens.userId as Id<'users'>,
      label: parsed.data.deviceLabel ?? 'FamFin Companion',
    },
  )

  const origin = new URL(request.url).origin
  return jsonResponse(
    {
      apiKey: minted.apiKey,
      keyPrefix: minted.keyPrefix,
      householdId: minted.householdId,
      ingestUrl: `${origin}/api/v1/raw-ingestions`,
    },
    201,
  )
})

const LINK_CODE_TTL_MS = 2 * 60 * 1000

export const createCompanionLinkCode = mutation({
  args: {
    deviceLabel: v.optional(v.string()),
  },
  returns: v.object({
    code: v.string(),
    expiresAt: v.number(),
  }),
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx)
    if (!userId) throw new ConvexError('Unauthorized')
    const householdId = await ensureHouseholdForUser(ctx, userId)

    const rawBytes = new Uint8Array(24)
    crypto.getRandomValues(rawBytes)
    const code = `flc_${bytesToHex(rawBytes)}`
    const codeHash = await sha256Hex(code)
    const now = Date.now()
    const expiresAt = now + LINK_CODE_TTL_MS
    const label = args.deviceLabel?.trim().slice(0, 80) || 'FamFin Companion'

    await ctx.db.insert('companionLinkCodes', {
      householdId,
      userId,
      codeHash,
      label,
      createdAt: now,
      expiresAt,
    })

    return { code, expiresAt }
  },
})

export const consumeCompanionLinkCode = internalMutation({
  args: {
    code: v.string(),
    deviceLabel: v.optional(v.string()),
  },
  returns: v.union(
    v.null(),
    v.object({
      apiKey: v.string(),
      keyPrefix: v.string(),
      householdId: v.id('households'),
      label: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    if (!args.code.startsWith('flc_')) return null
    const codeHash = await sha256Hex(args.code)
    const linkCode = await ctx.db
      .query('companionLinkCodes')
      .withIndex('by_codeHash', (q) => q.eq('codeHash', codeHash))
      .unique()

    const now = Date.now()
    if (
      !linkCode ||
      linkCode.consumedAt !== undefined ||
      linkCode.expiresAt < now
    ) {
      return null
    }

    await ctx.db.patch('companionLinkCodes', linkCode._id, {
      consumedAt: now,
    })

    const apiKey = generateRawApiKey()
    const tokenHash = await sha256Hex(apiKey)
    const keyPrefix = apiKey.slice(0, 12)
    const label =
      args.deviceLabel?.trim().slice(0, 80) || linkCode.label || 'FamFin Companion'

    await ctx.db.insert('companionApiKeys', {
      householdId: linkCode.householdId,
      userId: linkCode.userId,
      label,
      keyPrefix,
      tokenHash,
      createdAt: now,
    })

    return {
      apiKey,
      keyPrefix,
      householdId: linkCode.householdId,
      label,
    }
  },
})

const exchangeLinkCodeBodySchema = z.strictObject({
  code: z.string().trim().min(1).max(128),
  deviceLabel: z.string().trim().min(1).max(80).optional(),
})

export const exchangeCompanionLinkCode = httpAction(async (ctx, request) => {
  const contentType = request.headers.get('content-type') ?? ''
  if (contentType.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return jsonResponse({ error: 'Content-Type must be application/json' }, 415)
  }

  let parsedJson: unknown
  try {
    parsedJson = await request.json()
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400)
  }

  const parsed = exchangeLinkCodeBodySchema.safeParse(parsedJson)
  if (!parsed.success) {
    return jsonResponse({ error: 'Invalid exchange request' }, 400)
  }

  const minted = await ctx.runMutation(
    internal.companionKeys.consumeCompanionLinkCode,
    {
      code: parsed.data.code,
      deviceLabel: parsed.data.deviceLabel,
    },
  )

  if (!minted) {
    return jsonResponse({ error: 'Invalid or expired link code' }, 401)
  }

  const origin = new URL(request.url).origin
  return jsonResponse(
    {
      apiKey: minted.apiKey,
      keyPrefix: minted.keyPrefix,
      householdId: minted.householdId,
      ingestUrl: `${origin}/api/v1/raw-ingestions`,
    },
    201,
  )
})
