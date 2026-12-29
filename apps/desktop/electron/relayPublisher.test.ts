import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLocalBackend } from '@famfin/backend'
import { InMemorySecretStore } from '@famfin/collector'
import { parseFamfinSnapshot } from '@famfin/shared'
import { afterEach, describe, expect, it } from 'vitest'
import {
  RELAY_PUBLISH_TOKEN_KEY,
  createRelayPublisher,
  validateRelayUrl,
} from './relayPublisher.ts'

describe('desktop relayPublisher', () => {
  const tempDirs: Array<string> = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('validates relay URLs strictly', () => {
    expect(validateRelayUrl('https://relay.famfin.example/')).toBe(
      'https://relay.famfin.example',
    )
    expect(validateRelayUrl('http://127.0.0.1:8787/')).toBe(
      'http://127.0.0.1:8787',
    )
    expect(validateRelayUrl('http://localhost:8787/sub/')).toBe(
      'http://localhost:8787/sub',
    )

    expect(() => validateRelayUrl('http://relay.famfin.example')).toThrow()
    expect(() => validateRelayUrl('ftp://relay.famfin.example')).toThrow()
    expect(() =>
      validateRelayUrl('https://user:pass@relay.famfin.example'),
    ).toThrow()
    expect(() =>
      validateRelayUrl('https://relay.famfin.example?foo=bar'),
    ).toThrow()
  })

  it('persists non-secret config in 0600 JSON, stores token strictly in secretStore, and publishes a validated snapshot', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-relay-pub-'))
    tempDirs.push(dir)
    const configPath = path.join(dir, 'relay-config.json')
    const dbPath = path.join(dir, 'famfin.db')
    const backend = createLocalBackend({ dbPath })
    const secretStore = new InMemorySecretStore()

    const captured: Array<{
      url: string
      auth: string | null
      body: string
    }> = []

    const publisher = createRelayPublisher({
      getConfigPath: () => configPath,
      secretStore,
      getLocalBackend: () => backend,
      now: () => 1_767_000_000_000,
      fetchFn: async (input, init) => {
        const headers = new Headers(init?.headers)
        captured.push({
          url: String(input),
          auth: headers.get('authorization'),
          body: String(init?.body ?? ''),
        })
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      },
    })

    try {
      const initial = await publisher.getStatus()
      expect(initial).toEqual({
        configured: false,
        relayUrl: null,
        hasToken: false,
        autoPublish: false,
        lastPublishedAt: null,
        lastError: null,
        canDeployCloudflare: false,
        hasCloudflareLocalConfig: false,
      })

      const saved = await publisher.saveConfig({
        relayUrl: 'https://relay.famfin.example/',
        publishToken: 'super-secret-relay-token',
        autoPublish: true,
      })
      expect(saved.configured).toBe(true)
      expect(saved.relayUrl).toBe('https://relay.famfin.example')
      expect(saved.hasToken).toBe(true)
      expect(saved.autoPublish).toBe(true)

      // Token must live in secretStore ONLY, never in relay-config.json
      expect(await secretStore.get(RELAY_PUBLISH_TOKEN_KEY)).toBe(
        'super-secret-relay-token',
      )
      const diskJson = fs.readFileSync(configPath, 'utf8')
      expect(diskJson).not.toContain('super-secret-relay-token')

      // Saving with blank token leaves existing Keychain token intact
      const resaved = await publisher.saveConfig({
        relayUrl: 'https://relay.famfin.example',
        publishToken: '',
        autoPublish: false,
      })
      expect(resaved.configured).toBe(true)
      expect(resaved.hasToken).toBe(true)
      expect(resaved.autoPublish).toBe(false)

      // Publish now sends valid famfin.snapshot/v1 with Bearer auth
      const published = await publisher.publishNow()
      expect(published.lastPublishedAt).toBe(1_767_000_000_000)
      expect(published.lastError).toBeNull()
      expect(captured).toHaveLength(1)
      expect(captured[0]?.url).toBe(
        'https://relay.famfin.example/api/snapshot',
      )
      expect(captured[0]?.auth).toBe('Bearer super-secret-relay-token')
      const parsed = parseFamfinSnapshot(JSON.parse(captured[0]!.body))
      expect(parsed.schema).toBe('famfin.snapshot/v1')

      // Clear removes both JSON config and Keychain secret
      const cleared = await publisher.clearConfig()
      expect(cleared.configured).toBe(false)
      expect(cleared.hasToken).toBe(false)
      expect(await secretStore.get(RELAY_PUBLISH_TOKEN_KEY)).toBeNull()
      expect(fs.existsSync(configPath)).toBe(false)
    } finally {
      backend.close()
    }
  })

  it('checks live relay health and reports snapshot freshness or errors', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-relay-health-'))
    tempDirs.push(dir)
    const configPath = path.join(dir, 'relay-config.json')
    const dbPath = path.join(dir, 'famfin.db')
    const backend = createLocalBackend({ dbPath })
    const secretStore = new InMemorySecretStore()

    let mode: 'healthy' | 'empty' | 'down' = 'healthy'

    const publisher = createRelayPublisher({
      getConfigPath: () => configPath,
      secretStore,
      getLocalBackend: () => backend,
      now: () => 1_767_000_000_000,
      fetchFn: async (input) => {
        expect(String(input)).toBe('https://relay.famfin.example/health')
        if (mode === 'down') {
          return new Response(JSON.stringify({ error: 'Relay not configured' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(
          JSON.stringify({
            ok: true,
            hasSnapshot: mode === 'healthy',
            generatedAt: mode === 'healthy' ? '2026-12-29T12:30:00.000Z' : null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      },
    })

    try {
      const unconfigured = await publisher.checkHealth()
      expect(unconfigured.ok).toBe(false)

      await publisher.saveConfig({
        relayUrl: 'https://relay.famfin.example',
        publishToken: 'token-123',
        autoPublish: true,
      })

      const healthy = await publisher.checkHealth()
      expect(healthy.ok).toBe(true)
      expect(healthy.hasSnapshot).toBe(true)
      expect(healthy.generatedAt).toBe('2026-12-29T12:30:00.000Z')

      mode = 'empty'
      const empty = await publisher.checkHealth()
      expect(empty.ok).toBe(true)
      expect(empty.hasSnapshot).toBe(false)

      mode = 'down'
      const down = await publisher.checkHealth()
      expect(down.ok).toBe(false)
      expect(down.error).toContain('503')
    } finally {
      backend.close()
    }
  })
})
