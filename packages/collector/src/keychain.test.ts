import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_KEYCHAIN_SERVICE,
  InMemorySecretStore,
  MacOsKeychainStore,
  listConfiguredProviders,
  loadIngestConfig,
  loadProviderCredentials,
  saveIngestConfigToStore,
  saveProviderCredentialsToStore,
} from './keychain.ts'
import type { ChildProcess } from 'node:child_process'
import type { ExecFileFn, SpawnFn } from './keychain.ts'

interface MockKeychainHarness {
  store: MacOsKeychainStore
  spawnCalls: Array<{
    binary: string
    args: ReadonlyArray<string>
    stdinText: string
  }>
  execCalls: Array<{ binary: string; args: ReadonlyArray<string> }>
  backingMap: Map<string, string>
}

function createMockKeychainHarness(service = DEFAULT_KEYCHAIN_SERVICE): MockKeychainHarness {
  const backingMap = new Map<string, string>()
  const spawnCalls: MockKeychainHarness['spawnCalls'] = []
  const execCalls: MockKeychainHarness['execCalls'] = []

  const spawnFn = ((binary: string, args: ReadonlyArray<string>) => {
    const child = new EventEmitter() as ChildProcess
    const stdin = new PassThrough()
    const stdout = new PassThrough()
    const stderr = new PassThrough()
    const chunks: Array<Buffer> = []

    stdin.on('data', (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })
    stdin.on('end', () => {
      const stdinText = Buffer.concat(chunks).toString('utf8')
      spawnCalls.push({ binary, args: [...args], stdinText })
      const match = stdinText
        .trim()
        .match(
          /^add-generic-password -U -s (\S+) -a (\S+) -w (\S+)$/,
        )
      if (!match) {
        stderr.write('security: invalid command\n')
        child.emit('close', 1)
        return
      }
      const [, svc, account, encoded] = match
      backingMap.set(`${svc}:${account}`, encoded)
      child.emit('close', 0)
    })

    Object.assign(child, { stdin, stdout, stderr })
    return child
  }) as unknown as SpawnFn

  const execFileFn: ExecFileFn = (binary, args) => {
    execCalls.push({ binary, args: [...args] })
    const cmd = args[0]
    const svc = args[2]
    const account = args[4]
    const key = `${svc}:${account}`

    if (cmd === 'find-generic-password') {
      const value = backingMap.get(key)
      if (value === undefined) {
        const error = Object.assign(
          new Error('The specified item could not be found in the keychain.'),
          { code: 44, stderr: 'security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain.' },
        )
        return Promise.reject(error)
      }
      return Promise.resolve({ stdout: `${value}\n`, stderr: '' })
    }

    if (cmd === 'delete-generic-password') {
      if (!backingMap.has(key)) {
        const error = Object.assign(
          new Error('The specified item could not be found in the keychain.'),
          { code: 44, stderr: 'The specified item could not be found in the keychain.' },
        )
        return Promise.reject(error)
      }
      backingMap.delete(key)
      return Promise.resolve({ stdout: '', stderr: '' })
    }

    return Promise.reject(new Error(`Unexpected command ${cmd}`))
  }

  const store = new MacOsKeychainStore({
    service,
    spawnFn,
    execFileFn,
  })

  return { store, spawnCalls, execCalls, backingMap }
}

describe('MacOsKeychainStore', () => {
  it('writes secrets via security -i stdin as base64 and never puts secrets in argv', async () => {
    const { store, spawnCalls } = createMockKeychainHarness()
    const secretPayload = JSON.stringify({
      userCode: 'demo-user',
      password: 'UltraSecret!@#$%^&*()"\'\\ \nPassword',
    })

    await store.set('provider:hapoalim', secretPayload)

    expect(spawnCalls.length).toBeGreaterThanOrEqual(1)
    for (const call of spawnCalls) {
      expect(call.binary).toBe('/usr/bin/security')
      expect(call.args).toEqual(['-i'])
      expect(call.args.join(' ')).not.toContain('UltraSecret')
      expect(call.args.join(' ')).not.toContain('demo-user')
    }

    const expectedEncoded = Buffer.from(secretPayload, 'utf8').toString('base64')
    expect(spawnCalls[0].stdinText).toBe(
      `add-generic-password -U -s ${DEFAULT_KEYCHAIN_SERVICE} -a provider:hapoalim -w ${expectedEncoded}\n`,
    )

    const loaded = await store.get('provider:hapoalim')
    expect(loaded).toBe(secretPayload)
  })

  it('returns null when an account is not found and ignores not-found on delete', async () => {
    const { store } = createMockKeychainHarness()
    expect(await store.get('ingest-config')).toBeNull()
    await expect(store.delete('ingest-config')).resolves.toBeUndefined()
  })

  it('tracks configured accounts across set and delete', async () => {
    const { store } = createMockKeychainHarness()
    await store.set('ingest-config', JSON.stringify({ token: 't', url: 'https://demo.convex.site' }))
    await store.set('provider:hapoalim', JSON.stringify({ userCode: 'u', password: 'p' }))
    await store.set('provider:max', JSON.stringify({ username: 'u', password: 'p' }))

    expect(await store.listAccounts()).toEqual([
      'ingest-config',
      'provider:hapoalim',
      'provider:max',
    ])

    await store.delete('provider:max')
    expect(await store.listAccounts()).toEqual([
      'ingest-config',
      'provider:hapoalim',
    ])
    expect(await store.get('provider:max')).toBeNull()
  })

  it('rejects unsafe account identifiers that could break security -i syntax', async () => {
    const { store } = createMockKeychainHarness()
    await expect(store.set('bad account', 'value')).rejects.toThrow(/Invalid Keychain/)
    await expect(store.set('bad\naccount', 'value')).rejects.toThrow(/Invalid Keychain/)
    await expect(store.get('bad"quote')).rejects.toThrow(/Invalid Keychain/)
  })
})

describe('InMemorySecretStore and typed helpers', () => {
  it('stores and lists ingest config and provider credentials', async () => {
    const store = new InMemorySecretStore()

    await saveIngestConfigToStore(store, {
      token: 'ingest-token-123',
      url: 'https://demo.convex.site/api/v1/raw-ingestions',
    })
    await saveProviderCredentialsToStore(store, 'hapoalim', {
      userCode: 'demo',
      password: 'secret',
    })
    await saveProviderCredentialsToStore(store, 'leumi', {
      username: 'demo2',
      password: 'secret2',
    })

    expect(await loadIngestConfig(store)).toEqual({
      token: 'ingest-token-123',
      url: 'https://demo.convex.site/api/v1/raw-ingestions',
    })
    expect(await loadProviderCredentials(store, 'hapoalim')).toEqual({
      userCode: 'demo',
      password: 'secret',
    })
    expect(await listConfiguredProviders(store)).toEqual(['hapoalim', 'leumi'])
  })
})
