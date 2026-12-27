/**
 * Minimal OS-agnostic secret store interface (implemented by MacOsKeychainStore
 * in production and InMemorySecretStore in tests).
 */
export interface BackendSecretStore {
  get: (account: string) => Promise<string | null>
  set: (account: string, value: string) => Promise<void>
  delete: (account: string) => Promise<void>
}

export class InMemoryBackendSecretStore implements BackendSecretStore {
  private readonly store = new Map<string, string>()

  async get(account: string): Promise<string | null> {
    return this.store.get(account) ?? null
  }

  async set(account: string, value: string): Promise<void> {
    this.store.set(account, value)
  }

  async delete(account: string): Promise<void> {
    this.store.delete(account)
  }
}
