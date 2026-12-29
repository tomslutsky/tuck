import { trpc } from '~/lib/trpc'
import type {
  AssistantProposal,
  ProposalResolution,
  RawIngestionProvider,
  RunDataSyncProposal,
} from '@famfin/shared'

export type SyncItemRunState = 'idle' | 'running' | 'done' | 'error'

export interface ExecuteProposalOptions {
  threadId?: string
  messageId?: string
  proposal: AssistantProposal
  selectedKeys?: Array<string>
  onSyncItemState?: (targetId: string, state: SyncItemRunState, detail?: string) => void
}

async function runDataSyncTargets(
  proposal: RunDataSyncProposal,
  selectedKeys: Array<string> | undefined,
  onSyncItemState?: (
    targetId: string,
    state: SyncItemRunState,
    detail?: string,
  ) => void,
): Promise<ProposalResolution> {
  const selectedSet = selectedKeys ? new Set(selectedKeys) : null
  const targets = selectedSet
    ? proposal.items.filter((i) => selectedSet.has(i.targetId))
    : proposal.items

  if (targets.length === 0) {
    throw new Error('לא נבחרו מקורות לרענון')
  }

  let succeeded = 0
  let failed = 0
  const errors: Array<string> = []

  const bankProviders: Array<RawIngestionProvider> = []
  const bankTargetIdsByProvider = new Map<RawIngestionProvider, string>()

  for (const item of targets) {
    if (item.kind === 'bank' && item.provider) {
      bankProviders.push(item.provider)
      bankTargetIdsByProvider.set(item.provider, item.targetId)
      continue
    }

    onSyncItemState?.(item.targetId, 'running')
    try {
      if (item.kind === 'boi_fx') {
        const res = await trpc.fx.syncBoiRates.mutate()
        onSyncItemState?.(
          item.targetId,
          'done',
          res.usdIlsRate ? `USD/ILS ${res.usdIlsRate.toFixed(3)}` : 'עודכן',
        )
        succeeded += 1
      } else if (item.kind === 'yahoo_prices') {
        const res = await trpc.fx.syncSymbolPrices.mutate()
        onSyncItemState?.(
          item.targetId,
          'done',
          `${res.symbolsUpdated} ניירות עודכנו`,
        )
        succeeded += 1
      } else if (item.kind === 'ibkr') {
        await trpc.investments.triggerIbkrSync.mutate({ force: true })
        onSyncItemState?.(item.targetId, 'done', 'סונכרן')
        succeeded += 1
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'שגיאת סנכרון'
      onSyncItemState?.(item.targetId, 'error', msg)
      failed += 1
      errors.push(`${item.label}: ${msg}`)
    }
  }

  if (bankProviders.length > 0) {
    const bridge = window.famfin
    if (!bridge) {
      for (const provider of bankProviders) {
        const tid = bankTargetIdsByProvider.get(provider)!
        onSyncItemState?.(tid, 'error', 'גשר הסנכרון אינו זמין')
        failed += 1
      }
      errors.push('גשר הסנכרון המקומי אינו זמין')
    } else {
      const unsub = bridge.onSyncProgress((ev) => {
        const tid = bankTargetIdsByProvider.get(ev.provider)
        if (!tid) return
        if (ev.stage === 'completed') {
          onSyncItemState?.(tid, 'done', ev.message)
        } else if (ev.stage === 'failed') {
          onSyncItemState?.(tid, 'error', ev.message)
        } else {
          onSyncItemState?.(tid, 'running', ev.message)
        }
      })
      try {
        for (const provider of bankProviders) {
          const tid = bankTargetIdsByProvider.get(provider)!
          onSyncItemState?.(tid, 'running')
          try {
            const res = await bridge.runSync({ provider })
            const detail =
              res.status === 'duplicate'
                ? 'עדכני'
                : `${res.transactionCount} תנועות`
            onSyncItemState?.(tid, 'done', detail)
            succeeded += 1
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'שגיאת סנכרון'
            onSyncItemState?.(tid, 'error', msg)
            failed += 1
            errors.push(`${provider}: ${msg}`)
          }
        }
      } finally {
        unsub()
      }
    }
  }

  const now = Date.now()
  if (succeeded === 0 && failed > 0) {
    return {
      status: 'failed',
      updatedAt: now,
      selectedKeys: targets.map((t) => t.targetId),
      resultSummary: errors[0] ?? 'הסנכרון נכשל',
    }
  }

  return {
    status: 'applied',
    updatedAt: now,
    selectedKeys: targets.map((t) => t.targetId),
    resultSummary:
      failed > 0
        ? `רענון הושלם חלקית (${succeeded} הצליחו, ${failed} נכשלו)`
        : succeeded === 1
          ? 'מקור אחד עודכן בהצלחה'
          : `${succeeded} מקורות עודכנו בהצלחה`,
  }
}

export async function executeProposal(
  options: ExecuteProposalOptions,
): Promise<ProposalResolution> {
  const { threadId, messageId, proposal, selectedKeys, onSyncItemState } =
    options

  if (proposal.action === 'run_data_sync') {
    return runDataSyncTargets(proposal, selectedKeys, onSyncItemState)
  }

  const res = await trpc.proposals.execute.mutate({
    threadId,
    messageId,
    proposal,
    selectedKeys,
  })
  return res.resolution
}
