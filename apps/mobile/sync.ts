import {
  openSnapshot,
  pairingSchema,
  preparePhone,
} from '@tuck/shared/mobileSync'
import { getRandomBytesAsync } from 'expo-crypto'
import * as files from 'expo-file-system/legacy'
import * as store from 'expo-secure-store'
import type { PhonePairing } from '@tuck/shared/mobileSync'

const secret = 'tuck.phone.v1'
const marker = 'tuck.state.v1'
const protectedKey = {
  requireAuthentication: true,
  authenticationPrompt: 'פתיחת Tuck',
  keychainService: 'tuck.private.v1',
}
type Checkpoint = {
  id: string
  sequence: number
  receivedAt?: string
  expiresAt?: number
}
const path = (state: Checkpoint) =>
  files.documentDirectory + 'tuck-' + state.id + '-' + state.sequence + '.json'
export async function checkpoint(): Promise<Checkpoint | null> {
  const value = await store.getItemAsync(marker)
  if (!value) return null
  const parsed = JSON.parse(value)
  if (
    !/^[0-9a-f]{32}$/.test(parsed.id) ||
    !Number.isSafeInteger(parsed.sequence) ||
    parsed.sequence < 0
  )
    throw new Error('Invalid checkpoint')
  return parsed
}
async function commit(state: Checkpoint) {
  await store.setItemAsync(marker, JSON.stringify(state))
}
async function request(
  pairing: PhonePairing,
  action: string,
  token: string,
  options: RequestInit,
) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  try {
    const response = await fetch(
      pairing.baseUrl + '/v1/devices/' + pairing.id + '/' + action,
      {
        ...options,
        signal: controller.signal,
        redirect: 'error',
        headers: { ...options.headers, Authorization: 'Bearer ' + token },
      },
    )
    if (response.status === 304 && action === 'snapshot') return null
    if (response.status === 404 && action === 'snapshot') return null
    if (!response.ok) throw new Error('Service unavailable')
    return action === 'snapshot' ? await response.json() : null
  } finally {
    clearTimeout(timer)
  }
}
export async function pair(qr: string) {
  if (await checkpoint()) throw new Error('Already paired')
  // Async Expo Crypto uses the OS RNG, including in development.
  const random = await getRandomBytesAsync(32)
  const { pairing, claim, claimToken, expiresAt } = preparePhone(
    qr,
    () => random,
  )
  random.fill(0)
  await store.setItemAsync(secret, JSON.stringify(pairing), protectedKey)
  try {
    await request(pairing, 'claim', claimToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(claim),
    })
    const state = { id: pairing.id, sequence: 0, expiresAt }
    await commit(state)
    return { state, pairing }
  } catch (error) {
    await store.deleteItemAsync(secret, protectedKey)
    throw error
  }
}
export async function unlock(state: Checkpoint) {
  const pairing = pairingSchema.parse(
    JSON.parse((await store.getItemAsync(secret, protectedKey)) ?? 'null'),
  )
  if (pairing.id !== state.id) throw new Error('Wrong device')
  return pairing
}
export async function cached(pairing: PhonePairing, state: Checkpoint) {
  const envelope = JSON.parse(await files.readAsStringAsync(path(state)))
  const result = openSnapshot(envelope, pairing, state.sequence - 1)
  if (result.sequence !== state.sequence) throw new Error('Wrong cache version')
  return result.snapshot
}
export async function refresh(
  pairing: PhonePairing,
  state: Checkpoint,
  restore = false,
) {
  const envelope = await request(pairing, 'snapshot', pairing.readToken, {
    headers:
      state.sequence && !restore
        ? { 'If-None-Match': '"' + state.sequence + '"' }
        : {},
  })
  if (envelope === null) return null
  const { sequence, snapshot } = openSnapshot(
    envelope,
    pairing,
    restore ? state.sequence - 1 : state.sequence,
  )
  const next = {
    id: pairing.id,
    sequence,
    receivedAt: new Date().toISOString(),
  }
  // Persist ciphertext first. The secure pointer also serves as the replay floor.
  await files.writeAsStringAsync(path(next), JSON.stringify(envelope))
  await commit(next)
  if (state.sequence && sequence !== state.sequence)
    await files
      .deleteAsync(path(state), { idempotent: true })
      .catch(() => undefined)
  return { state: next, snapshot }
}
export async function disconnect() {
  await store.deleteItemAsync(secret, protectedKey)
  await store.deleteItemAsync(marker)
  if (files.documentDirectory) {
    const entries = await files.readDirectoryAsync(files.documentDirectory)
    await Promise.all(
      entries
        .filter((f) => /^tuck-[0-9a-f]{32}-\d+\.json$/.test(f))
        .map((f) =>
          files.deleteAsync(files.documentDirectory + f, { idempotent: true }),
        ),
    )
  }
}
