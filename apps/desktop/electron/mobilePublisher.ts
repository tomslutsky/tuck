import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import {
  createInvite,
  sealSnapshot,
  tokenHash,
  verifyClaim,
} from '@tuck/shared/mobileSync'
import { mobileCommand } from './mobileTypes.ts'
import type { MobileSnapshot } from '@tuck/shared/mobile'
import type { MobileStatus } from './mobileTypes.ts'

interface Device {
  id: string
  label: string
  secretKey: string
  publicKey: string
  pairedAt: number
  sequence: number
  lastUpload?: number
  revoke?: boolean
  toggle?: boolean
  dirty?: boolean
}
interface State {
  baseUrl: string
  token: string
  enabled: boolean
  devices: Array<Device>
  // Store only daily observations of the displayed gross total, inside safeStorage.
  history?: Array<{ date: string; amount: number }>
}
interface Options {
  file: string
  storage: {
    encryptString: (value: string) => Buffer
    decryptString: (value: Buffer) => string
  }
  snapshot: () => MobileSnapshot
  fetchFn?: typeof fetch
}

export function createMobilePublisher({
  file,
  storage,
  snapshot,
  fetchFn = fetch,
}: Options) {
  let loaded = false
  let state: State
  let invitation:
    | (ReturnType<typeof createInvite> & {
        label: string
        claim?: ReturnType<typeof verifyClaim>
        invalid?: boolean
        checking?: boolean
      })
    | undefined
  let pairingBusy = false
  let approving: Device | undefined
  let running: Promise<void> | undefined
  let rerun = false
  let debounce: NodeJS.Timeout | undefined
  const uploads = new Map<string, AbortController>()

  function load() {
    if (loaded) return
    state = fs.existsSync(file)
      ? JSON.parse(storage.decryptString(fs.readFileSync(file)))
      : { baseUrl: '', token: '', enabled: false, devices: [] }
    loaded = true
  }
  function save(next = state) {
    fs.writeFileSync(
      file + '.tmp',
      storage.encryptString(JSON.stringify(next)),
      { mode: 0o600, flush: true },
    )
    fs.renameSync(file + '.tmp', file)
  }
  function status(error?: string): MobileStatus {
    if (invitation && invitation.invite.expiresAt <= Date.now())
      invitation = undefined
    return {
      baseUrl: state.baseUrl,
      enabled: state.enabled,
      error,
      devices: state.devices.map((d) => ({
        id: d.id,
        label: d.label,
        pairedAt: d.pairedAt,
        lastUpload: d.lastUpload,
        pending:
          d === approving
            ? 'upload'
            : d.revoke
              ? 'revoke'
              : d.toggle
                ? 'toggle'
                : d.dirty || uploads.has(d.id)
                  ? 'upload'
                  : null,
      })),
      invitation: invitation && {
        label: invitation.label,
        id: invitation.invite.id,
        qr:
          invitation.claim || invitation.invalid
            ? ''
            : JSON.stringify(invitation.invite),
        verified: !!invitation.claim,
        invalid: !!invitation.invalid,
        expiresAt: invitation.invite.expiresAt,
      },
    }
  }
  async function request(
    id: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ) {
    const timeout = AbortSignal.timeout(30000)
    const response = await fetchFn(
      state.baseUrl + '/v1/devices/' + encodeURIComponent(id) + path,
      {
        method: path === '' ? 'DELETE' : path === '/claim' ? 'GET' : 'PUT',
        redirect: 'error',
        headers: {
          Authorization: 'Bearer ' + state.token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      },
    )
    if (path === '/claim' && response.status === 404) return response
    if (!response.ok) throw new Error('Mobile request failed')
    return response
  }

  function cancelInvitation() {
    if (!invitation) return
    // Forget the only desktop key immediately. A disconnected invite expires
    // on the service even if cleanup fails and can never be approved locally.
    const id = invitation.invite.id
    invitation = undefined
    if (approving?.id !== id) void request(id, '').catch(() => {})
  }

  // Re-read mutable flags after network awaits. A pause or revocation can arrive mid-request.
  const enabledNow = () => state.enabled
  const canPublish = (device: Device) => enabledNow() && !device.revoke
  const anotherPass = () => rerun
  // One export per pass. Reserve the sequence on disk before sending any bytes.
  async function flush() {
    let data: MobileSnapshot | undefined
    await Promise.all(
      state.devices.map(async (d) => {
        try {
          if (d === approving) return
          if (d.revoke) {
            await request(d.id, '')
            state.devices = state.devices.filter((other) => other !== d)
            save()
            return
          }
          if (d.toggle) {
            const enabled = state.enabled
            await request(d.id, '/enabled', { enabled })
            if (state.enabled !== enabled) return
            d.toggle = false
            save()
          }
          if (!canPublish(d) || !d.dirty) return
          if (!data) {
            data = snapshot()
            const { asOf, total } = data.wealth
            const history = (state.history ?? [])
              .filter((point) => point.date < asOf)
              .slice(-365)
            history.push({ date: asOf, amount: total })
            state.history = history
            if (history.length > 1)
              data = { ...data, wealth: { ...data.wealth, history } }
          }
          d.sequence++
          save()
          const sealed = sealSnapshot(
            data,
            d.id,
            d.sequence,
            d.secretKey,
            d.publicKey,
            randomBytes,
          )
          const controller = new AbortController()
          uploads.set(d.id, controller)
          d.dirty = false
          try {
            await request(d.id, '/snapshot', sealed, controller.signal)
            d.lastUpload = Date.now()
          } catch {
            d.dirty = canPublish(d)
          } finally {
            uploads.delete(d.id)
          }
          save()
        } catch {
          // Retain pending work. Never forward remote responses or secrets to logs.
        }
      }),
    )
  }
  function drain() {
    if (running) {
      rerun = true
      return running
    }
    running = (async () => {
      do {
        rerun = false
        await flush()
      } while (anotherPass())
    })().finally(() => {
      running = undefined
    })
    return running
  }
  function publish() {
    if (!state.enabled) return
    for (const d of state.devices) if (!d.revoke) d.dirty = true
    return drain()
  }
  function changed() {
    if (!loaded || !state.enabled) return
    clearTimeout(debounce)
    debounce = setTimeout(() => void publish(), 2500)
  }
  function retry(startup = false) {
    try {
      load()
      if (startup && state.enabled) return publish()
      return drain()
    } catch {
      /* Keychain unavailable. Retry when unlocked. */
    }
  }

  async function execute(raw: unknown): Promise<MobileStatus> {
    load()
    const cmd = mobileCommand.parse(raw)
    if (cmd.type === 'status') {
      const current = invitation
      if (
        !current ||
        current.claim ||
        current.invalid ||
        current.checking ||
        current.invite.expiresAt <= Date.now()
      )
        return status()
      current.checking = true
      try {
        const response = await request(current.invite.id, '/claim')
        if (response.ok && current === invitation) {
          const input = await response.json()
          try {
            current.claim = verifyClaim(current.invite, input)
          } catch {
            current.invalid = true
          }
        }
        return status()
      } finally {
        current.checking = false
      }
    }
    if (cmd.type === 'configure') {
      const baseUrl = new URL(cmd.baseUrl).href.replace(/\/+$/, '')
      if (
        pairingBusy ||
        invitation ||
        (state.devices.length && baseUrl !== state.baseUrl)
      )
        return status('יש לבטל את כל החיבורים לפני החלפת שרת.')
      const next = { ...state, baseUrl, token: cmd.token }
      save(next)
      state = next
      void drain()
      return status()
    }
    if (!state.token) return status('יש להגדיר שרת ואסימון ניהול.')
    if (cmd.type === 'toggle') {
      state.enabled = cmd.enabled
      cancelInvitation()
      clearTimeout(debounce)
      for (const d of state.devices)
        if (!d.revoke) {
          d.toggle = true
          d.dirty = cmd.enabled
          uploads.get(d.id)?.abort()
        }
      save()
      void drain()
      return status()
    }
    if (cmd.type === 'revoke') {
      if (invitation?.invite.id === cmd.id) cancelInvitation()
      const d = state.devices.find((item) => item.id === cmd.id)
      if (d) {
        d.revoke = true
        d.secretKey = ''
        uploads.get(d.id)?.abort()
        save()
        void drain()
      }
      return status()
    }
    if (!state.enabled) return status('יש להפעיל סנכרון למובייל.')
    if (cmd.type === 'publish') {
      void publish()
      return status()
    }
    if (pairingBusy) return status('מתבצע חיבור מכשיר.')
    pairingBusy = true
    try {
      if (cmd.type === 'invite') {
        cancelInvitation()
        const next = createInvite(state.baseUrl, randomBytes)
        const { id, claimToken, expiresAt } = next.invite
        await request(id, '/invite', {
          claimHash: tokenHash(claimToken),
          expiresAt,
        })
        if (enabledNow()) invitation = { ...next, label: cmd.label }
        return status()
      }
      const current = invitation
      if (
        !current ||
        cmd.id !== current.invite.id ||
        current.invite.expiresAt <= Date.now()
      )
        return status('ההזמנה אינה בתוקף. יש ליצור הזמנה חדשה.')
      // Approve the exact key verified during polling. Never accept one from the renderer.
      if (!current.claim) return status('יש להמתין לסריקה מאומתת בטלפון.')
      const claim = current.claim
      // If approval is interrupted, retry deletion on restart before forgetting the pairing.
      const device: Device = {
        id: cmd.id,
        label: current.label,
        pairedAt: Date.now(),
        publicKey: claim.publicKey,
        secretKey: '',
        sequence: 0,
        revoke: true,
      }
      approving = device
      state.devices.push(device)
      save()
      await request(cmd.id, '/approve', claim)
      if (
        current === invitation &&
        enabledNow() &&
        state.devices.includes(device)
      ) {
        device.secretKey = current.secretKey
        device.revoke = false
        device.dirty = true
      }
      invitation = undefined
      approving = undefined
      save()
      void drain()
      return status()
    } catch {
      if (cmd.type === 'approve' && state.devices.some((d) => d.id === cmd.id))
        invitation = undefined
      return status(
        'החיבור לא הושלם. יש לבדוק את השרת ואת הסריקה בטלפון ולנסות שוב.',
      )
    } finally {
      pairingBusy = false
      if (approving) {
        approving = undefined
        void drain()
      }
    }
  }
  return { execute, changed, retry }
}
