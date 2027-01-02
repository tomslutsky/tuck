import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createLocalBackend } from '@tuck/backend'
import { buildMobileSnapshot } from '@tuck/mcp'
import {
  envelopeSchema,
  openSnapshot,
  preparePhone,
} from '@tuck/shared/mobileSync'
import { expect, it } from 'vitest'
import worker, { Device } from '../../mobile-sync/src/worker.ts'
import { createMobilePublisher } from './mobilePublisher.ts'

it('pairs two phones through the worker, persists a pending pause and revokes only one phone', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-mobile-'))
  const backend = createLocalBackend({ dbPath: ':memory:' })
  const databases: Array<DatabaseSync> = []
  try {
    const devices = new Map<unknown, Device>()
    const token = 'fictional-admin'
    const baseUrl = 'https://mobile.example'
    const env = {
      MOBILE_ADMIN_TOKEN: token,
      DEVICES: {
        idFromName: (name: string) => name,
        get(id: unknown) {
          if (!devices.has(id)) {
            const db = new DatabaseSync(':memory:')
            databases.push(db)
            devices.set(
              id,
              new Device({
                storage: {
                  sql: {
                    exec: (query, ...args) => db.prepare(query).all(...args),
                  },
                  transactionSync(fn) {
                    db.exec('BEGIN')
                    try {
                      const value = fn()
                      db.exec('COMMIT')
                      return value
                    } catch (error) {
                      db.exec('ROLLBACK')
                      throw error
                    }
                  },
                },
              }),
            )
          }
          return devices.get(id)!
        },
      },
    }
    let offline = false
    let holdUpload = ''
    let aborted = false
    const snapshot = buildMobileSnapshot(backend)
    snapshot.wealth.asOf = '2026-11-30'
    const options = {
      file: path.join(dir, 'mobile.enc'),
      storage: {
        encryptString: (s: string) => Buffer.from(s).reverse(),
        decryptString: (b: Buffer) => b.reverse().toString(),
      },
      snapshot: () => snapshot,
      fetchFn: async (
        input: Parameters<typeof fetch>[0],
        init?: RequestInit,
      ) => {
        if (offline) throw new Error('offline')
        if (String(input) === holdUpload) {
          return new Promise<Response>((_, reject) => {
            init!.signal!.addEventListener(
              'abort',
              () => {
                aborted = true
                reject(new Error('aborted'))
              },
              { once: true },
            )
          })
        }
        return worker.fetch(new Request(input, init), env)
      },
    }
    let publisher = createMobilePublisher(options)
    expect(
      (await publisher.execute({ type: 'configure', token, baseUrl })).enabled,
    ).toBe(false)
    await publisher.execute({ type: 'toggle', enabled: true })
    async function pair(label: string) {
      const { invitation } = await publisher.execute({ type: 'invite', label })
      const { pairing, claim, claimToken } = preparePhone(
        invitation!.qr,
        randomBytes,
      )
      const id = pairing.id
      const url = baseUrl + '/v1/devices/' + id
      const get = () =>
        worker.fetch(
          new Request(url + '/snapshot', {
            headers: { Authorization: 'Bearer ' + pairing.readToken },
          }),
          env,
        )
      const response = await worker.fetch(
        new Request(url + '/claim', {
          method: 'POST',
          body: JSON.stringify(claim),
          headers: { Authorization: 'Bearer ' + claimToken },
        }),
        env,
      )
      expect(response.ok).toBe(true)
      expect(
        (await publisher.execute({ type: 'approve', id })).error,
      ).toBeTruthy()
      const status = await publisher.execute({ type: 'status' })
      expect(status.invitation).toMatchObject({ verified: true, qr: '' })
      expect((await get()).ok).toBe(false)
      expect(
        (await publisher.execute({ type: 'approve', id })).error,
      ).toBeUndefined()
      await publisher.retry()
      expect(
        openSnapshot(await (await get()).json(), pairing, 0).snapshot,
      ).toEqual(snapshot)
      return { id, get, pairing }
    }
    const challenge = (
      await publisher.execute({ type: 'invite', label: 'Invalid' })
    ).invitation!
    const scanned = preparePhone(challenge.qr, randomBytes)
    const other = preparePhone(challenge.qr, randomBytes)
    const swapped = await worker.fetch(
      new Request(baseUrl + '/v1/devices/' + challenge.id + '/claim', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + scanned.claimToken },
        body: JSON.stringify({
          ...scanned.claim,
          publicKey: other.claim.publicKey,
        }),
      }),
      env,
    )
    expect(swapped.ok).toBe(true)
    expect(
      (await publisher.execute({ type: 'status' })).invitation,
    ).toMatchObject({ invalid: true, verified: false })
    expect(
      (await publisher.execute({ type: 'approve', id: challenge.id })).error,
    ).toBeTruthy()
    const cancelled = (
      await publisher.execute({ type: 'invite', label: 'Cancelled' })
    ).invitation!
    await publisher.execute({ type: 'revoke', id: cancelled.id })
    expect(
      (
        await publisher.execute({
          type: 'approve',
          id: cancelled.id,
        })
      ).error,
    ).toBeTruthy()
    const a = await pair('A')
    const b = await pair('B')
    const envelope = envelopeSchema.parse(await (await a.get()).json())
    expect(() => openSnapshot(envelope, a.pairing, envelope.sequence)).toThrow()
    expect(() =>
      openSnapshot(
        { ...envelope, sequence: envelope.sequence + 1 },
        a.pairing,
        0,
      ),
    ).toThrow()
    const altered =
      (envelope.box[0] === '0' ? '1' : '0') + envelope.box.slice(1)
    expect(() =>
      openSnapshot({ ...envelope, box: altered }, a.pairing, 0),
    ).toThrow()
    const status = await publisher.execute({ type: 'status' })
    expect(status.devices).toHaveLength(2)
    expect(JSON.stringify(status)).not.toContain(token)
    expect(fs.readFileSync(options.file, 'utf8')).not.toContain(token)
    offline = true
    await publisher.execute({ type: 'toggle', enabled: false })
    await publisher.retry()
    publisher = createMobilePublisher(options)
    expect(
      (await publisher.execute({ type: 'status' })).devices.every(
        (d) => d.pending === 'toggle',
      ),
    ).toBe(true)
    offline = false
    snapshot.wealth.asOf = '2026-12-01'
    snapshot.wealth.total = 1250
    await publisher.retry(true)
    expect((await a.get()).status).toBe(403)
    await publisher.execute({ type: 'toggle', enabled: true })
    await publisher.retry()
    expect(
      openSnapshot(await (await a.get()).json(), a.pairing, 1).sequence,
    ).toBe(2)
    expect(
      openSnapshot(await (await a.get()).json(), a.pairing, 1).snapshot.wealth
        .history,
    ).toEqual([
      { date: '2026-11-30', amount: 0 },
      { date: '2026-12-01', amount: 1250 },
    ])
    holdUpload = baseUrl + '/v1/devices/' + a.id + '/snapshot'
    await publisher.execute({ type: 'publish' })
    offline = true
    await publisher.execute({ type: 'revoke', id: a.id })
    await publisher.retry()
    expect(aborted).toBe(true)
    holdUpload = ''
    publisher = createMobilePublisher(options)
    offline = false
    await publisher.retry(true)
    expect((await a.get()).status).toBe(410)
    const body = await (await b.get()).json()
    expect(openSnapshot(body, b.pairing, 2).sequence).toBeGreaterThan(3)
    expect(() => openSnapshot(body, a.pairing, 2)).toThrow()
  } finally {
    backend.close()
    databases.forEach((db) => db.close())
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
