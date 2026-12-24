import { afterEach, describe, expect, it, vi } from 'vitest'
import { ManualHapoalim } from './hapoalim.ts'
import { parseCliArgs, runCli } from './cli.ts'

const args = ['--provider', 'hapoalim', '--manual-login', '--dry-run']

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Hapoalim manual login', () => {
  it('only enables manual login for live Hapoalim sessions', () => {
    expect(() => parseCliArgs([...args, '--fixture'])).toThrow('--manual-login')
    expect(() =>
      parseCliArgs(['--provider', 'leumi', '--manual-login']),
    ).toThrow('--manual-login')
  })

  it.each(['verified', 'timeout', 'data failure'])(
    'handles %s without terminal credentials or uploads',
    async (outcome) => {
      const prompt = vi.fn()
      const fetchFn = vi.fn()
      const stderr = vi.fn()
      const stdout = vi.fn()
      const waitForFunction = vi.fn(
        (
          matches: (urls: Array<string>) => boolean,
          _options: unknown,
          urls: Array<string>,
        ) => {
          for (const url of [
            'https://login.bankhapoalim.co.il/verification',
            'https://example.org/ng-portals/rb/he/homepage',
          ]) {
            vi.stubGlobal('location', new URL(url))
            expect(matches(urls)).toBe(false)
          }
          if (outcome === 'timeout')
            throw Object.assign(new Error('sensitive details'), {
              name: 'TimeoutError',
            })
          vi.stubGlobal(
            'location',
            new URL(
              'https://login.bankhapoalim.co.il/ng-portals/rb/he/homepage/?private=discard',
            ),
          )
          expect(matches(urls)).toBe(true)
        },
      )
      vi.spyOn(ManualHapoalim.prototype, 'initialize').mockImplementation(
        function (this: ManualHapoalim) {
          Object.assign(this, { page: { waitForFunction } })
          return Promise.resolve()
        },
      )
      const navigate = vi
        .spyOn(ManualHapoalim.prototype, 'navigateTo')
        .mockResolvedValue()
      const collect = vi
        .spyOn(ManualHapoalim.prototype, 'fetchData')
        .mockImplementation(() => {
          if (outcome === 'data failure') throw new Error('sensitive details')
          return Promise.resolve({ success: true, accounts: [] })
        })
      const terminate = vi
        .spyOn(ManualHapoalim.prototype, 'terminate')
        .mockResolvedValue()
      const exit = await runCli(args, {
        env: {},
        isTTY: true,
        prompt,
        fetchFn,
        stderr,
        stdout,
      })
      expect(navigate).toHaveBeenCalledOnce()
      expect(waitForFunction).toHaveBeenCalledWith(
        expect.any(Function),
        expect.objectContaining({ timeout: 180000 }),
        expect.any(Array),
      )
      expect(prompt).not.toHaveBeenCalled()
      expect(fetchFn).not.toHaveBeenCalled()
      expect(terminate).toHaveBeenCalledOnce()
      expect(collect).toHaveBeenCalledTimes(outcome === 'timeout' ? 0 : 1)
      expect(exit).toBe(outcome === 'verified' ? 0 : 1)
      const messages = stderr.mock.calls.flat().join(' ')
      expect(messages).not.toContain('sensitive details')
      if (outcome === 'timeout')
        expect(messages).toContain('waiting for sign-in (TIMEOUT)')
      if (outcome === 'data failure')
        expect(messages).toContain('loading account data after sign-in')
    },
  )
})
