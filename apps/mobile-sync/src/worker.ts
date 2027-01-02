import { InvalidBody, readBody } from './body.ts'

interface Env {
  MOBILE_ADMIN_TOKEN: string
  DEVICES: {
    idFromName: (name: string) => unknown
    get: (id: unknown) => { fetch: (request: Request) => Promise<Response> }
  }
}

function firstRow(rows: Iterable<Record<string, unknown>>) {
  for (const row of rows) return row
  return undefined
}

interface Storage {
  sql: {
    exec: (
      query: string,
      ...args: Array<string | number>
    ) => Iterable<Record<string, unknown>>
  }
  transactionSync: <T>(callback: () => T) => T
}

type Claim = { publicKey: string; readHash: string }
type State =
  | { kind: 'revoked' }
  | { kind: 'invite'; expiresAt: number; claimHash: string; pending?: Claim }
  | {
      kind: 'active'
      readHash: string
      enabled: boolean
      snapshot?: {
        sequence: number
        nonce: string
        version: string
        count: number
      }
    }

const encoder = new TextEncoder()
const headers = { 'Cache-Control': 'private, no-store' }
const hex64 = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const integer = (n: unknown): n is number => Number.isSafeInteger(n)
const fail = (status: number) =>
  Response.json({ error: status }, { status, headers })
const ok = () => new Response(null, { status: 204, headers })

async function hash(token: string) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(token))
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

function equal(a: string, b: string) {
  let diff = 0
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url)
    if (url.protocol !== 'https:') return fail(400)
    const match =
      /^\/v1\/devices\/([a-f0-9]{32})(?:\/(invite|claim|approve|enabled|snapshot))?$/.exec(
        url.pathname,
      )
    if (!match) return fail(404)
    const route = request.method + ' ' + (match.at(2) ?? '')
    const token = /^Bearer (\S+)$/i.exec(
      request.headers.get('Authorization') ?? '',
    )?.[1]
    if (!token) return fail(401)
    if (route === 'GET snapshot' || route === 'POST claim') {
      if (!/^[a-fA-F0-9]{64}$/.test(token)) return fail(401)
    } else if (
      !env.MOBILE_ADMIN_TOKEN ||
      !equal(await hash(token), await hash(env.MOBILE_ADMIN_TOKEN))
    ) {
      return fail(401)
    }
    try {
      return await env.DEVICES.get(env.DEVICES.idFromName(match[1])).fetch(
        request,
      )
    } catch {
      return fail(503)
    }
  },
}

export class Device {
  private storage: Storage
  constructor(ctx: { storage: Storage }) {
    this.storage = ctx.storage
    const sql = this.storage.sql
    sql.exec(
      'CREATE TABLE IF NOT EXISTS device (id INTEGER PRIMARY KEY, data TEXT NOT NULL)',
    )
    sql.exec(
      'CREATE TABLE IF NOT EXISTS chunks (version TEXT, idx INTEGER, data TEXT NOT NULL, PRIMARY KEY(version, idx))',
    )
    // Discard uploads interrupted by a runtime restart.
    const state = this.load()
    sql.exec(
      'DELETE FROM chunks WHERE version <> ?',
      state?.kind === 'active' ? (state.snapshot?.version ?? '') : '',
    )
  }

  private load() {
    const row = firstRow(
      this.storage.sql.exec('SELECT data FROM device WHERE id=1'),
    )
    return row ? (JSON.parse(String(row.data)) as State) : undefined
  }

  private save(state: State) {
    this.storage.sql.exec(
      'INSERT OR REPLACE INTO device VALUES (1, ?)',
      JSON.stringify(state),
    )
    return ok()
  }

  async fetch(request: Request) {
    const path = new URL(request.url).pathname.split('/')[4] ?? ''
    const route = request.method + ' ' + path
    const sql = this.storage.sql
    const version = crypto.randomUUID()
    let count = 0
    let committed = false
    try {
      const digest =
        route === 'GET snapshot' || route === 'POST claim'
          ? await hash(request.headers.get('Authorization')!.slice(7))
          : ''
      const upload = route === 'PUT snapshot'
      const initial = this.load()
      if (upload && (initial?.kind !== 'active' || !initial.enabled))
        return fail(403)
      const body = [
        'PUT invite',
        'POST claim',
        'PUT approve',
        'PUT enabled',
        'PUT snapshot',
      ].includes(route)
        ? await readBody(
            request,
            upload
              ? (chunk) => {
                  const current = this.load()
                  if (current?.kind !== 'active' || !current.enabled)
                    throw new InvalidBody()
                  sql.exec(
                    'INSERT INTO chunks VALUES (?, ?, ?)',
                    version,
                    count++,
                    chunk,
                  )
                }
              : undefined,
          )
        : {}

      // No awaits between the authoritative state check and commit.
      const result = this.storage.transactionSync(() => {
        const state = this.load()
        if (route === 'DELETE ') {
          sql.exec('DELETE FROM chunks')
          return this.save({ kind: 'revoked' })
        }
        if (state?.kind === 'revoked') return fail(410)
        if (route === 'PUT invite') {
          const { claimHash, expiresAt } = body
          const now = Date.now()
          if (
            !hex64(claimHash) ||
            !integer(expiresAt) ||
            expiresAt <= now ||
            expiresAt > now + 360000
          )
            return fail(400)
          if (state) return fail(409)
          return this.save({ kind: 'invite', claimHash, expiresAt })
        }
        if (
          route === 'GET claim' ||
          route === 'POST claim' ||
          route === 'PUT approve'
        ) {
          if (state?.kind !== 'invite' || state.expiresAt <= Date.now())
            return fail(404)
          if (route === 'GET claim')
            return state.pending
              ? Response.json(state.pending, { headers })
              : fail(404)
          const { publicKey, readHash } = body
          if (!hex64(publicKey) || !hex64(readHash)) return fail(400)
          if (route === 'POST claim') {
            if (!equal(digest, state.claimHash)) return fail(401)
            if (state.pending) return fail(409)
            return this.save({ ...state, pending: { publicKey, readHash } })
          }
          if (
            state.pending?.publicKey !== publicKey ||
            state.pending.readHash !== readHash
          )
            return fail(409)
          return this.save({ kind: 'active', readHash, enabled: true })
        }
        if (state?.kind !== 'active') return fail(404)
        if (route === 'PUT enabled') {
          if (typeof body.enabled !== 'boolean') return fail(400)
          return this.save({ ...state, enabled: body.enabled })
        }
        if (!state.enabled) return fail(403)
        const { snapshot } = state
        if (upload) {
          const { sequence, nonce } = body
          if (
            !integer(sequence) ||
            sequence < 1 ||
            typeof nonce !== 'string' ||
            !/^[a-fA-F0-9]{48}$/.test(nonce)
          )
            return fail(400)
          if (snapshot && sequence <= snapshot.sequence) return fail(409)
          if (snapshot)
            sql.exec('DELETE FROM chunks WHERE version=?', snapshot.version)
          return this.save({
            ...state,
            snapshot: { sequence, nonce, version, count },
          })
        }
        if (route !== 'GET snapshot') return fail(405)
        if (!equal(digest, state.readHash)) return fail(401)
        if (!snapshot) return fail(404)
        const ETag = '"' + snapshot.sequence + '"'
        const responseHeaders = {
          ...headers,
          ETag,
          'Content-Type': 'application/json',
        }
        if (request.headers.get('If-None-Match') === ETag)
          return new Response(null, { status: 304, headers: responseHeaders })
        let index = 0
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `{"sequence":${snapshot.sequence},"nonce":"${snapshot.nonce}","box":"`,
              ),
            )
          },
          pull: (controller) => {
            const live = this.load()
            if (
              live?.kind !== 'active' ||
              !live.enabled ||
              live.snapshot?.version !== snapshot.version
            )
              throw new Error('Download interrupted')
            const row = firstRow(
              sql.exec(
                'SELECT data FROM chunks WHERE version=? AND idx=?',
                snapshot.version,
                index++,
              ),
            )
            if (typeof row?.data !== 'string') throw new Error('Missing chunk')
            controller.enqueue(encoder.encode(row.data))
            if (index === snapshot.count) {
              controller.enqueue(encoder.encode('"}'))
              controller.close()
            }
          },
        })
        return new Response(stream, { headers: responseHeaders })
      })
      committed = upload && result.ok
      return result
    } catch (error) {
      return fail(error instanceof InvalidBody ? 400 : 503)
    } finally {
      if (count && !committed)
        sql.exec('DELETE FROM chunks WHERE version=?', version)
    }
  }
}
