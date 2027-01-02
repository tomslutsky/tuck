import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import worker, { Device } from './src/worker.ts'

const admin = 'fictional-admin'
const claim = 'c'.repeat(64)
const read = 'd'.repeat(64)
const hash = (token) => createHash('sha256').update(token).digest('hex')
const invitation = () => ({
  claimHash: hash(claim),
  expiresAt: Date.now() + 60000,
})
const keys = { publicKey: 'b'.repeat(64), readHash: hash(read) }
const snapshot = {
  sequence: 1,
  box: 'ff'.repeat(600000),
  nonce: 'a'.repeat(48),
}

function fixture() {
  const db = new DatabaseSync(':memory:')
  const storage = {
    sql: { exec: (query, ...args) => db.prepare(query).all(...args) },
    transactionSync(fn) {
      db.exec('BEGIN')
      try {
        const result = fn()
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
  let device = new Device({ storage })
  const env = {
    MOBILE_ADMIN_TOKEN: admin,
    DEVICES: {
      idFromName: (id) => id,
      get(id) {
        assert.equal(id, 'a'.repeat(32))
        return device
      },
    },
  }
  const url = 'https://example.org/v1/devices/' + 'a'.repeat(32)
  const call = (method, path, token = admin, body, headers = {}, base = url) =>
    worker.fetch(
      new Request(base + path, {
        method,
        headers: { authorization: 'Bearer ' + token, ...headers },
        body: body instanceof ReadableStream ? body : JSON.stringify(body),
        duplex: 'half',
      }),
      env,
    )
  async function pair() {
    assert.equal(
      (await call('PUT', '/invite', admin, invitation())).status,
      204,
    )
    assert.equal((await call('POST', '/claim', claim, keys)).status, 204)
    assert.equal((await call('PUT', '/approve', admin, keys)).status, 204)
  }
  return {
    call,
    pair,
    db,
    url,
    restart() {
      device = new Device({ storage })
    },
  }
}

test('HTTPS, authorization, expiry, one redemption and exact approval', async (t) => {
  const { call, url } = fixture()
  const invite = invitation()
  assert.equal(
    (
      await call(
        'PUT',
        '/invite',
        admin,
        invite,
        {},
        url.replace('https:', 'http:'),
      )
    ).status,
    400,
  )
  assert.equal(
    (await call('PUT', '/invite', admin, invite, {}, url + '0')).status,
    404,
  )
  assert.equal((await call('PUT', '/invite', read, invite)).status, 401)
  assert.equal(
    (
      await call('PUT', '/invite', admin, {
        ...invite,
        expiresAt: Date.now() + 400000,
      })
    ).status,
    400,
  )
  assert.equal((await call('PUT', '/invite', admin, invite)).status, 204)
  assert.equal((await call('GET', '/claim')).status, 404)
  assert.equal((await call('POST', '/claim', read, keys)).status, 401)
  const results = await Promise.all(
    [1, 2].map(() => call('POST', '/claim', claim, keys)),
  )
  assert.deepEqual(results.map((r) => r.status).sort(), [204, 409])
  assert.equal((await call('PUT', '/invite', admin, invite)).status, 409)
  assert.equal((await call('GET', '/claim', claim)).status, 401)
  assert.deepEqual(await (await call('GET', '/claim')).json(), keys)
  assert.equal(
    (await call('PUT', '/approve', admin, { ...keys, readHash: hash(claim) }))
      .status,
    409,
  )
  t.mock.method(Date, 'now', () => invite.expiresAt)
  assert.equal((await call('PUT', '/approve', admin, keys)).status, 404)
  assert.equal((await call('GET', '/claim')).status, 404)
})

test('chunked snapshots, conditional reads, pause, restart and permanent deletion', async () => {
  const { call, pair, restart, db } = fixture()
  await pair()
  const put = (body) => call('PUT', '/snapshot', admin, body)
  const get = () => call('GET', '/snapshot', read)
  assert.equal((await get()).status, 404)
  assert.equal((await call('PUT', '/snapshot', read, snapshot)).status, 401)
  assert.equal((await put(snapshot)).status, 204)
  restart()
  assert.equal((await put(snapshot)).status, 409)
  assert.equal((await put({ ...snapshot, sequence: 0 })).status, 400)
  assert.equal(
    (await put({ ...snapshot, sequence: 2, nonce: 'aa' })).status,
    400,
  )
  assert.equal(
    (await put({ ...snapshot, sequence: 2, box: snapshot.box + 'xx' })).status,
    400,
  )
  const result = await get()
  assert.equal(result.headers.get('etag'), '"1"')
  assert.deepEqual(await result.json(), snapshot)
  const conditional = (token) =>
    call('GET', '/snapshot', token, undefined, { 'If-None-Match': '"1"' })
  assert.equal((await conditional(claim)).status, 401)
  assert.equal((await conditional(read)).status, 304)
  assert.equal(
    (await call('PUT', '/enabled', admin, { enabled: false })).status,
    204,
  )
  assert.equal((await conditional(read)).status, 403)
  assert.equal((await put({ ...snapshot, sequence: 2 })).status, 403)
  assert.equal(
    (await call('PUT', '/enabled', admin, { enabled: true })).status,
    204,
  )
  assert.equal((await conditional(read)).status, 304)
  assert.equal((await call('DELETE', '', read)).status, 401)
  assert.equal((await call('DELETE', '')).status, 204)
  restart()
  assert.equal((await get()).status, 410)
  assert.equal((await call('PUT', '/invite', admin, invitation())).status, 410)
  assert.equal((await put(snapshot)).ok, false)
  assert.equal(db.prepare('SELECT count(*) n FROM chunks').get().n, 0)
  assert.deepEqual(
    JSON.parse(db.prepare('SELECT data FROM device').get().data),
    { kind: 'revoked' },
  )
})

test('an older in-flight upload cannot replace a newer commit', async () => {
  const { pair, call } = fixture()
  await pair()
  let controller
  const body = new ReadableStream({
    start(c) {
      controller = c
    },
  })
  const slow = call('PUT', '/snapshot', admin, body)
  const encode = (s) => new TextEncoder().encode(s)
  controller.enqueue(encode('{"bo'))
  controller.enqueue(encode('x":"' + snapshot.box))
  const latest = { ...snapshot, sequence: 2, box: '1234' }
  assert.equal((await call('PUT', '/snapshot', admin, latest)).status, 204)
  controller.enqueue(encode('","sequence":1,"nonce":"' + snapshot.nonce + '"}'))
  controller.close()
  assert.equal((await slow).status, 409)
  assert.deepEqual(await (await call('GET', '/snapshot', read)).json(), latest)
})

test('accepts exactly 64 MiB of hex and rejects overflow without replacing it', async () => {
  const { pair, call, db } = fixture()
  await pair()
  const block = new TextEncoder().encode('ab'.repeat(32768))
  function upload(extra) {
    let index = 0
    return call(
      'PUT',
      '/snapshot',
      admin,
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('{"box":"'))
        },
        pull(c) {
          if (index++ < 1024) return c.enqueue(block)
          c.enqueue(
            new TextEncoder().encode(
              extra + '","nonce":"' + snapshot.nonce + '","sequence":2}',
            ),
          )
          c.close()
        },
      }),
    )
  }
  assert.equal((await upload('')).status, 204)
  assert.equal((await upload('ab')).status, 400)
  assert.equal(
    db.prepare('SELECT sum(length(data)) n FROM chunks').get().n,
    64 * 1024 * 1024,
  )
})
