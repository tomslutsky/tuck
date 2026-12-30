import { randomUUID } from 'node:crypto'
import {
  assistantProposalSchema,
  proposalResolutionSchema,
} from '@famfin/shared'
import { TRPCError } from '@trpc/server'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { assistantMessages, assistantThreads } from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'
import type { ProposalResolution } from '@famfin/shared'

export const assistantTurnPartSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('tool'),
    itemId: z.string(),
    toolName: z.string(),
    status: z.enum(['running', 'completed', 'error']),
    argsSummary: z.string().optional(),
    outputSummary: z.string().optional(),
    error: z.string().optional(),
    proposal: assistantProposalSchema.optional(),
    proposalResolution: proposalResolutionSchema.optional(),
  }),
  z.object({
    kind: z.literal('reasoning'),
    itemId: z.string(),
    text: z.string(),
    done: z.boolean(),
  }),
  z.object({
    kind: z.literal('message'),
    itemId: z.string(),
    text: z.string(),
    phase: z.string().optional(),
    done: z.boolean(),
  }),
])

export type AssistantTurnPartDto = z.infer<typeof assistantTurnPartSchema>

const partsEnvelopeSchema = z.object({
  version: z.literal(1),
  parts: z.array(assistantTurnPartSchema),
})

export function parseAssistantPartsJson(
  raw: string | null | undefined,
): Array<AssistantTurnPartDto> {
  if (!raw) return []
  try {
    const parsed = partsEnvelopeSchema.safeParse(JSON.parse(raw))
    if (parsed.success) return parsed.data.parts
  } catch {
    // ignore corrupt legacy payloads
  }
  return []
}

export function serializeAssistantPartsJson(
  parts: Array<AssistantTurnPartDto>,
) {
  return JSON.stringify({
    version: 1,
    parts,
  })
}

export interface AssistantThreadSummaryDto {
  id: string
  title: string
  provider: string
  providerSessionId?: string
  model?: string
  effort?: 'low' | 'medium' | 'high'
  pinned: boolean
  messageCount: number
  createdAt: number
  updatedAt: number
}

export interface AssistantMessageDto {
  id: string
  threadId: string
  role: 'user' | 'assistant'
  status: 'streaming' | 'done' | 'error' | 'aborted'
  text: string
  parts: Array<AssistantTurnPartDto>
  error?: string
  durationMs?: number
  createdAt: number
  updatedAt: number
}

export interface AssistantThreadDetailDto extends AssistantThreadSummaryDto {
  messages: Array<AssistantMessageDto>
}

function normalizeEffort(
  value: string | null | undefined,
): 'low' | 'medium' | 'high' | undefined {
  if (value === 'low' || value === 'medium' || value === 'high') return value
  return undefined
}

export const listAssistantThreads = defineQuery((ctx) => {
  const rows = ctx.db
    .select({
      id: assistantThreads.id,
      title: assistantThreads.title,
      provider: assistantThreads.provider,
      providerSessionId: assistantThreads.providerSessionId,
      model: assistantThreads.model,
      effort: assistantThreads.effort,
      pinned: assistantThreads.pinned,
      createdAt: assistantThreads.createdAt,
      updatedAt: assistantThreads.updatedAt,
      messageCount: sql<number>`(
        select count(*) from assistant_messages
        where assistant_messages.thread_id = assistant_threads.id
      )`,
    })
    .from(assistantThreads)
    .where(eq(assistantThreads.householdId, ctx.householdId))
    .orderBy(desc(assistantThreads.pinned), desc(assistantThreads.updatedAt))
    .limit(50)
    .all()

  return rows.map<AssistantThreadSummaryDto>((row) => ({
    id: row.id,
    title: row.title,
    provider: row.provider,
    providerSessionId: row.providerSessionId ?? undefined,
    model: row.model ?? undefined,
    effort: normalizeEffort(row.effort),
    pinned: row.pinned !== 0,
    messageCount: Number(row.messageCount ?? 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }))
})

export const getAssistantThread = defineQuery(
  (ctx, input: { threadId: string }): AssistantThreadDetailDto | null => {
    const thread = ctx.db
      .select()
      .from(assistantThreads)
      .where(
        and(
          eq(assistantThreads.id, input.threadId),
          eq(assistantThreads.householdId, ctx.householdId),
        ),
      )
      .get()

    if (!thread) return null

    const msgRows = ctx.db
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.threadId, thread.id))
      .orderBy(asc(assistantMessages.createdAt))
      .all()

    const messages: Array<AssistantMessageDto> = msgRows.map((m) => ({
      id: m.id,
      threadId: m.threadId,
      role: m.role === 'user' ? 'user' : 'assistant',
      status:
        m.status === 'done' ||
        m.status === 'error' ||
        m.status === 'aborted' ||
        m.status === 'streaming'
          ? m.status
          : 'done',
      text: m.text,
      parts: parseAssistantPartsJson(m.partsJson),
      error: m.error ?? undefined,
      durationMs: m.durationMs ?? undefined,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    }))

    return {
      id: thread.id,
      title: thread.title,
      provider: thread.provider,
      providerSessionId: thread.providerSessionId ?? undefined,
      model: thread.model ?? undefined,
      effort: normalizeEffort(thread.effort),
      pinned: thread.pinned !== 0,
      messageCount: messages.length,
      createdAt: thread.createdAt,
      updatedAt: thread.updatedAt,
      messages,
    }
  },
)

export interface AppendAssistantTurnInput {
  threadId?: string
  title?: string
  provider?: 'codex' | 'claude'
  userMessageId: string
  assistantMessageId: string
  prompt: string
  model?: string
  effort?: 'low' | 'medium' | 'high'
  viewContextJson?: string
}

export const appendAssistantTurn = defineMutation(
  (ctx, input: AppendAssistantTurnInput) => {
    const now = Date.now()
    let threadId = input.threadId

    if (threadId) {
      const existing = ctx.db
        .select({ id: assistantThreads.id })
        .from(assistantThreads)
        .where(
          and(
            eq(assistantThreads.id, threadId),
            eq(assistantThreads.householdId, ctx.householdId),
          ),
        )
        .get()
      if (!existing) {
        threadId = undefined
      }
    }

    if (!threadId) {
      threadId = randomUUID()
      const derivedTitle =
        input.title?.trim() ||
        (input.prompt.length > 48
          ? `${input.prompt.slice(0, 48).trim()}…`
          : input.prompt.trim()) ||
        'שיחה חדשה'

      ctx.db
        .insert(assistantThreads)
        .values({
          id: threadId,
          householdId: ctx.householdId,
          title: derivedTitle,
          provider: input.provider ?? 'codex',
          model: input.model ?? null,
          effort: input.effort ?? null,
          pinned: 0,
          createdAt: now,
          updatedAt: now,
        })
        .run()
    } else {
      ctx.db
        .update(assistantThreads)
        .set({
          ...(input.provider ? { provider: input.provider } : {}),
          model: input.model ?? undefined,
          effort: input.effort ?? undefined,
          updatedAt: now,
        })
        .where(eq(assistantThreads.id, threadId))
        .run()
    }

    ctx.db
      .insert(assistantMessages)
      .values([
        {
          id: input.userMessageId,
          threadId,
          role: 'user',
          status: 'done',
          text: input.prompt,
          partsJson: serializeAssistantPartsJson([]),
          viewContextJson: input.viewContextJson ?? null,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: input.assistantMessageId,
          threadId,
          role: 'assistant',
          status: 'streaming',
          text: '',
          partsJson: serializeAssistantPartsJson([]),
          viewContextJson: null,
          createdAt: now + 1,
          updatedAt: now + 1,
        },
      ])
      .run()

    return { threadId }
  },
  { domain: 'assistant' },
)

export interface FinalizeAssistantMessageInput {
  threadId: string
  messageId: string
  status: 'done' | 'error' | 'aborted'
  text?: string
  parts: Array<AssistantTurnPartDto>
  error?: string
  durationMs?: number
  providerSessionId?: string
}

export const finalizeAssistantMessage = defineMutation(
  (ctx, input: FinalizeAssistantMessageInput) => {
    const now = Date.now()
    const thread = ctx.db
      .select({ id: assistantThreads.id })
      .from(assistantThreads)
      .where(
        and(
          eq(assistantThreads.id, input.threadId),
          eq(assistantThreads.householdId, ctx.householdId),
        ),
      )
      .get()
    if (!thread) return { updated: false }

    ctx.db
      .update(assistantMessages)
      .set({
        status: input.status,
        text: input.text ?? '',
        partsJson: serializeAssistantPartsJson(input.parts),
        error: input.error ?? null,
        durationMs: input.durationMs ?? null,
        updatedAt: now,
      })
      .where(
        and(
          eq(assistantMessages.id, input.messageId),
          eq(assistantMessages.threadId, input.threadId),
        ),
      )
      .run()

    ctx.db
      .update(assistantThreads)
      .set({
        ...(input.providerSessionId
          ? { providerSessionId: input.providerSessionId }
          : {}),
        updatedAt: now,
      })
      .where(eq(assistantThreads.id, input.threadId))
      .run()

    return { updated: true }
  },
  { domain: 'assistant' },
)

export const renameAssistantThread = defineMutation(
  (ctx, input: { threadId: string; title: string }) => {
    const trimmed = input.title.trim()
    if (!trimmed) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Thread title cannot be empty',
      })
    }
    ctx.db
      .update(assistantThreads)
      .set({ title: trimmed, updatedAt: Date.now() })
      .where(
        and(
          eq(assistantThreads.id, input.threadId),
          eq(assistantThreads.householdId, ctx.householdId),
        ),
      )
      .run()
    return { ok: true }
  },
  { domain: 'assistant' },
)

export const deleteAssistantThread = defineMutation(
  (ctx, input: { threadId: string }) => {
    const existing = ctx.db
      .select({
        id: assistantThreads.id,
        providerSessionId: assistantThreads.providerSessionId,
      })
      .from(assistantThreads)
      .where(
        and(
          eq(assistantThreads.id, input.threadId),
          eq(assistantThreads.householdId, ctx.householdId),
        ),
      )
      .get()

    if (!existing) {
      return { deleted: false, providerSessionId: undefined }
    }

    ctx.db
      .delete(assistantThreads)
      .where(eq(assistantThreads.id, existing.id))
      .run()

    return {
      deleted: true,
      providerSessionId: existing.providerSessionId ?? undefined,
    }
  },
  { domain: 'assistant' },
)

export interface UpdateProposalResolutionInput {
  threadId: string
  messageId: string
  proposalId: string
  resolution: ProposalResolution
}

export const updateProposalResolution = defineMutation(
  (ctx, input: UpdateProposalResolutionInput) => {
    const thread = ctx.db
      .select({ id: assistantThreads.id })
      .from(assistantThreads)
      .where(
        and(
          eq(assistantThreads.id, input.threadId),
          eq(assistantThreads.householdId, ctx.householdId),
        ),
      )
      .get()
    if (!thread) return { updated: false }

    const msg = ctx.db
      .select()
      .from(assistantMessages)
      .where(
        and(
          eq(assistantMessages.id, input.messageId),
          eq(assistantMessages.threadId, input.threadId),
        ),
      )
      .get()
    if (!msg) return { updated: false }

    const parts = parseAssistantPartsJson(msg.partsJson)
    let matched = false
    const nextParts = parts.map((part) => {
      if (
        part.kind === 'tool' &&
        part.proposal?.proposalId === input.proposalId
      ) {
        matched = true
        return {
          ...part,
          proposalResolution: input.resolution,
        }
      }
      return part
    })

    if (!matched) return { updated: false }

    const now = Date.now()
    ctx.db
      .update(assistantMessages)
      .set({
        partsJson: serializeAssistantPartsJson(nextParts),
        updatedAt: now,
      })
      .where(eq(assistantMessages.id, msg.id))
      .run()

    return { updated: true }
  },
  { domain: 'assistant' },
)
