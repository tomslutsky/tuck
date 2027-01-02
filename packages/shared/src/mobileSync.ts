import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { x25519 } from '@noble/curves/ed25519.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import {
  bytesToHex,
  bytesToUtf8,
  hexToBytes,
  utf8ToBytes,
} from '@noble/ciphers/utils.js'
import { z } from 'zod'
import { mobileSnapshotSchema } from './mobile.ts'
import type { MobileSnapshot } from './mobile.ts'

type RandomBytes = (n: number) => Uint8Array
const key = z.string().regex(/^[a-f0-9]{64}$/)
const deviceId = z.string().regex(/^[a-f0-9]{32}$/)
const origin = z
  .url({ protocol: /^https$/ })
  .refine(
    (value) =>
      value.length <= 300 && /^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/.test(value),
  )
const inviteSchema = z.strictObject({
  version: z.literal(2),
  id: deviceId,
  baseUrl: origin,
  claimToken: key,
  desktopKey: key,
  expiresAt: z.int().positive(),
  // This secret travels only via the local QR. Never send the invitation to the service.
  verificationKey: key,
})
export type MobileInvite = z.infer<typeof inviteSchema>
export const claimSchema = z.strictObject({ publicKey: key, readHash: key })
export const pairingSchema = z.strictObject({
  id: deviceId,
  baseUrl: origin,
  desktopKey: key,
  secretKey: key,
  readToken: key,
})
export type PhonePairing = z.infer<typeof pairingSchema>
export const envelopeSchema = z.strictObject({
  sequence: z.int().positive(),
  nonce: z.string().regex(/^[a-f0-9]{48}$/),
  box: z
    .string()
    .min(32)
    .max(64 * 1024 * 1024)
    .regex(/^[a-f0-9]+$/),
})
export function tokenHash(token: string) {
  return bytesToHex(sha256(utf8ToBytes(token)))
}
function derivePublicKey(secret: string) {
  return bytesToHex(x25519.getPublicKey(hexToBytes(key.parse(secret))))
}
export function createInvite(baseUrl: string, random: RandomBytes) {
  const secretKey = bytesToHex(random(32))
  const invite = inviteSchema.parse({
    version: 2,
    id: bytesToHex(random(16)),
    baseUrl: baseUrl.trim().replace(/\/+$/, ''),
    desktopKey: derivePublicKey(secretKey),
    claimToken: bytesToHex(random(32)),
    verificationKey: bytesToHex(random(32)),
    expiresAt: Date.now() + 300000,
  })
  return { invite, secretKey }
}
// The existing Worker accepts a hash of a read token. Derive that token
// from a QR-only secret, bound to this invitation and both public keys.
// A service that substitutes a key cannot produce the corresponding hash.
function readCredential(invite: MobileInvite, phoneKey: string) {
  const transcript = JSON.stringify([
    'tuck.pair/read/v2',
    invite.id,
    invite.baseUrl,
    invite.expiresAt,
    invite.desktopKey,
    phoneKey,
  ])
  return bytesToHex(
    hmac(sha256, hexToBytes(invite.verificationKey), utf8ToBytes(transcript)),
  )
}
export function verifyClaim(invite: MobileInvite, input: unknown) {
  const claim = claimSchema.parse(input)
  if (
    invite.expiresAt <= Date.now() ||
    tokenHash(readCredential(invite, claim.publicKey)) !== claim.readHash
  )
    throw new Error('Invalid device proof')
  return claim
}
export function preparePhone(qr: string, random: RandomBytes) {
  if (qr.length > 1600) throw new Error('Invalid invitation')
  const invite = inviteSchema.parse(JSON.parse(qr))
  const ttl = invite.expiresAt - Date.now()
  if (ttl <= 0 || ttl > 360000) throw new Error('Invalid expiry')
  const { id, desktopKey, baseUrl, claimToken } = invite
  const secretKey = bytesToHex(random(32))
  const publicKey = derivePublicKey(secretKey)
  const pairing = pairingSchema.parse({
    id,
    desktopKey,
    baseUrl,
    secretKey,
    readToken: readCredential(invite, publicKey),
  })
  const claim = {
    publicKey,
    readHash: tokenHash(pairing.readToken),
  }
  return { pairing, claim, claimToken, expiresAt: invite.expiresAt }
}

// One static key pair per endpoint per pairing. Bind both public keys in role order.
function cipher(
  id: string,
  sequence: number,
  secret: string,
  peer: string,
  sending: boolean,
  nonce: Uint8Array,
) {
  const own = derivePublicKey(secret)
  const keys = sending ? [own, peer] : [peer, own]
  const shared = x25519.getSharedSecret(
    hexToBytes(secret),
    hexToBytes(key.parse(peer)),
  )
  const context = utf8ToBytes(
    JSON.stringify(['tuck.mobile/v1', deviceId.parse(id), ...keys]),
  )
  const derived = hkdf(sha256, shared, hexToBytes(id), context, 32)
  return xchacha20poly1305(
    derived,
    nonce,
    utf8ToBytes(JSON.stringify(['tuck.mobile/v1', id, sequence])),
  )
}
export function sealSnapshot(
  snapshot: MobileSnapshot,
  id: string,
  sequence: number,
  secretKey: string,
  publicKey: string,
  random: RandomBytes,
) {
  const nonce = random(24)
  const bytes = utf8ToBytes(
    JSON.stringify(mobileSnapshotSchema.parse(snapshot)),
  )
  const box = cipher(id, sequence, secretKey, publicKey, true, nonce).encrypt(
    bytes,
  )
  return envelopeSchema.parse({
    sequence,
    box: bytesToHex(box),
    nonce: bytesToHex(nonce),
  })
}
export function openSnapshot(
  input: unknown,
  pairing: PhonePairing,
  previous: number,
) {
  const { sequence, box, nonce } = envelopeSchema.parse(input)
  if (sequence <= previous) throw new Error('Outdated snapshot')
  const plaintext = cipher(
    pairing.id,
    sequence,
    pairing.secretKey,
    pairing.desktopKey,
    false,
    hexToBytes(nonce),
  ).decrypt(hexToBytes(box))
  return {
    sequence,
    snapshot: mobileSnapshotSchema.parse(JSON.parse(bytesToUtf8(plaintext))),
  }
}
