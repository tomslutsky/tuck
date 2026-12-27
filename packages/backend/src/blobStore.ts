import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export interface BlobStore {
  put: (content: string | Buffer, extension?: string) => { hash: string; relativePath: string }
  get: (relativePath: string) => Buffer | null
}

export function sha256HexSync(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex')
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize)
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(record).sort()) {
      const entry = record[key]
      if (entry !== undefined) {
        sorted[key] = canonicalize(entry)
      }
    }
    return sorted
  }
  return value
}

export function canonicalSerialize(value: unknown): string {
  return JSON.stringify(canonicalize(value))
}

export function createFileBlobStore(baseDir: string): BlobStore {
  fs.mkdirSync(baseDir, { recursive: true, mode: 0o700 })

  return {
    put(content: string | Buffer, extension = 'bin') {
      const hash = sha256HexSync(content)
      const safeExt = extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin'
      const relativePath = `${hash.slice(0, 2)}/${hash}.${safeExt}`
      const fullPath = path.join(baseDir, relativePath)
      if (!fs.existsSync(fullPath)) {
        fs.mkdirSync(path.dirname(fullPath), { recursive: true, mode: 0o700 })
        fs.writeFileSync(fullPath, content, { mode: 0o600 })
      }
      return { hash, relativePath }
    },
    get(relativePath: string) {
      const fullPath = path.resolve(baseDir, relativePath)
      if (!fullPath.startsWith(path.resolve(baseDir) + path.sep)) {
        throw new Error('Invalid blob path')
      }
      if (!fs.existsSync(fullPath)) return null
      return fs.readFileSync(fullPath)
    },
  }
}

export function createInMemoryBlobStore(): BlobStore {
  const map = new Map<string, Buffer>()
  return {
    put(content: string | Buffer, extension = 'bin') {
      const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content
      const hash = sha256HexSync(buf)
      const relativePath = `${hash.slice(0, 2)}/${hash}.${extension}`
      map.set(relativePath, buf)
      return { hash, relativePath }
    },
    get(relativePath: string) {
      return map.get(relativePath) ?? null
    },
  }
}
