import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ElectronSafeStorageSecretStore } from './safeStorageSecretStore.ts'
import type { SafeStorageLike } from './safeStorageSecretStore.ts'

const tempDirs: Array<string> = []

function makeTempFilePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-safe-storage-'))
  tempDirs.push(dir)
  return path.join(dir, 'secrets.enc.json')
}

function createMockSafeStorage(available = true): SafeStorageLike {
  // Simple reversible XOR transform so ciphertext on disk never matches plaintext.
  const key = 0x5a
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plainText: string) => {
      const buf = Buffer.from(plainText, 'utf8')
      return Buffer.from(buf.map((byte) => byte ^ key))
    },
    decryptString: (encrypted: Buffer) => {
      return Buffer.from(encrypted.map((byte) => byte ^ key)).toString('utf8')
    },
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('ElectronSafeStorageSecretStore', () => {
  it('stores encrypted blobs with zero plaintext on disk and supports get/set/delete/listAccounts', async () => {
    const filePath = makeTempFilePath()
    const store = new ElectronSafeStorageSecretStore({
      filePath,
      safeStorage: createMockSafeStorage(true),
    })

    expect(await store.listAccounts()).toEqual([])
    expect(await store.get('provider:hapoalim')).toBeNull()

    const secretPayload = JSON.stringify({
      userCode: 'demo-user-123',
      password: 'super-secret-password-value',
    })
    await store.set('provider:hapoalim', secretPayload)
    await store.set('provider:max', 'max-secret-token')

    const onDisk = fs.readFileSync(filePath, 'utf8')
    expect(onDisk).not.toContain('demo-user-123')
    expect(onDisk).not.toContain('super-secret-password-value')
    expect(onDisk).not.toContain('max-secret-token')

    expect(await store.get('provider:hapoalim')).toBe(secretPayload)
    expect(await store.get('provider:max')).toBe('max-secret-token')
    expect(await store.listAccounts()).toEqual([
      'provider:hapoalim',
      'provider:max',
    ])

    await store.delete('provider:hapoalim')
    expect(await store.get('provider:hapoalim')).toBeNull()
    expect(await store.listAccounts()).toEqual(['provider:max'])

    // Deleting a non-existent key is a clean no-op.
    await store.delete('provider:nonexistent')
    expect(await store.listAccounts()).toEqual(['provider:max'])
  })

  it('rejects set and get when safeStorage encryption is unavailable and never writes plaintext', async () => {
    const filePath = makeTempFilePath()
    const store = new ElectronSafeStorageSecretStore({
      filePath,
      safeStorage: createMockSafeStorage(false),
    })

    await expect(
      store.set('provider:hapoalim', 'sensitive-password'),
    ).rejects.toThrow(/encryption is unavailable/i)
    await expect(store.get('provider:hapoalim')).rejects.toThrow(
      /encryption is unavailable/i,
    )
    expect(fs.existsSync(filePath)).toBe(false)
  })
})
