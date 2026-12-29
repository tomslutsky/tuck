import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'

export interface EncryptedSnapshotEnvelope {
  v: 1
  alg: 'aes-256-gcm'
  iv: string
  tag: string
  ct: string
}

export function deriveAes256Key(secret: string) {
  return createHash('sha256')
    .update('famfin-relay-snapshot-v1:')
    .update(secret)
    .digest()
}

export function encryptSnapshotPayload(plaintext: string, key: Buffer) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  const envelope: EncryptedSnapshotEnvelope = {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  }
  return `${JSON.stringify(envelope)}\n`
}

export function decryptSnapshotPayload(raw: string, key: Buffer) {
  const parsed = JSON.parse(raw) as Partial<EncryptedSnapshotEnvelope>
  if (
    parsed.v !== 1 ||
    parsed.alg !== 'aes-256-gcm' ||
    typeof parsed.iv !== 'string' ||
    typeof parsed.tag !== 'string' ||
    typeof parsed.ct !== 'string'
  ) {
    throw new Error('Invalid encrypted snapshot envelope')
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(parsed.iv, 'base64'),
  )
  decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'))
  const pt = Buffer.concat([
    decipher.update(Buffer.from(parsed.ct, 'base64')),
    decipher.final(),
  ])
  return pt.toString('utf8')
}
