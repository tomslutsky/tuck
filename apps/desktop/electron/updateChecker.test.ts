import { describe, expect, it, vi } from 'vitest'
import {
  GITHUB_RELEASES_REPO,
  checkGitHubReleaseUpdate,
  compareSemver,
  isAllowedGitHubReleaseUrl,
} from './updateChecker.ts'

describe('compareSemver', () => {
  it('compares major, minor, and patch versions cleanly', () => {
    expect(compareSemver('0.1.0', '0.1.0')).toBe(0)
    expect(compareSemver('v0.2.0', '0.1.9')).toBe(1)
    expect(compareSemver('0.1.0', 'v0.1.1')).toBe(-1)
    expect(compareSemver('1.10.0', '1.2.0')).toBe(1)
    expect(compareSemver('2.0.0', '1.99.99')).toBe(1)
  })

  it('handles prerelease versions according to SemVer precedence', () => {
    expect(compareSemver('1.0.0', '1.0.0-beta.1')).toBe(1)
    expect(compareSemver('1.0.0-beta.1', '1.0.0')).toBe(-1)
    expect(compareSemver('1.0.0-beta.2', '1.0.0-beta.1')).toBe(1)
    expect(compareSemver('1.0.0-beta.10', '1.0.0-beta.2')).toBe(1)
    expect(compareSemver('1.0.0-rc.1', '1.0.0-beta.9')).toBe(1)
    expect(compareSemver('1.0.0-alpha.1', '1.0.0-alpha')).toBe(1)
    expect(compareSemver('1.0.0-1', '1.0.0-alpha')).toBe(-1)
  })
})

describe('isAllowedGitHubReleaseUrl', () => {
  it('allows valid URLs under the expected repository', () => {
    expect(
      isAllowedGitHubReleaseUrl(
        `https://github.com/${GITHUB_RELEASES_REPO}/releases/tag/v0.2.0`,
      ),
    ).toBe(true)
    expect(
      isAllowedGitHubReleaseUrl(
        `https://github.com/${GITHUB_RELEASES_REPO}/releases/download/v0.2.0/Tuck-0.2.0-arm64.dmg`,
      ),
    ).toBe(true)
  })

  it('rejects untrusted hosts, protocols, other repos, and path traversal', () => {
    expect(
      isAllowedGitHubReleaseUrl('http://github.com/tomslutsky/tuck/releases'),
    ).toBe(false)
    expect(
      isAllowedGitHubReleaseUrl('https://evil.example/tomslutsky/tuck/x.dmg'),
    ).toBe(false)
    expect(
      isAllowedGitHubReleaseUrl('https://github.com/other/repo/releases'),
    ).toBe(false)
    expect(
      isAllowedGitHubReleaseUrl(
        'https://github.com/tomslutsky/tuck/../../other/repo/x.dmg',
      ),
    ).toBe(false)
  })
})

describe('checkGitHubReleaseUpdate', () => {
  const fixedNow = () => 1_770_000_000_000

  it('detects a newer release and prefers the arm64.dmg asset', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v0.2.0',
          name: 'Tuck 0.2.0',
          body: '- שיפורי יציבות\n- בדיקת עדכונים',
          published_at: '2026-12-30T08:00:00Z',
          html_url: 'https://github.com/tomslutsky/tuck/releases/tag/v0.2.0',
          assets: [
            {
              name: 'Tuck-0.2.0-x64.dmg',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-x64.dmg',
            },
            {
              name: 'Tuck-0.2.0-arm64.dmg',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-arm64.dmg',
            },
            {
              name: 'Tuck-0.2.0-arm64-mac.zip',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-arm64-mac.zip',
            },
            {
              name: 'SHA256SUMS.txt',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/SHA256SUMS.txt',
            },
          ],
        }),
        { status: 200 },
      ),
    )

    const result = await checkGitHubReleaseUpdate({
      currentVersion: '0.1.0',
      fetchFn,
      now: fixedNow,
      platform: 'darwin',
      canInstallOta: true,
    })

    expect(fetchFn).toHaveBeenCalledTimes(1)
    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe('https://api.github.com/repos/tomslutsky/tuck/releases/latest')
    expect(init?.signal).toBeInstanceOf(AbortSignal)

    expect(result).toEqual({
      currentVersion: '0.1.0',
      latestVersion: '0.2.0',
      updateAvailable: true,
      releaseUrl: 'https://github.com/tomslutsky/tuck/releases/tag/v0.2.0',
      downloadUrl:
        'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-arm64.dmg',
      zipUrl:
        'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-arm64-mac.zip',
      zipFileName: 'Tuck-0.2.0-arm64-mac.zip',
      checksumsUrl:
        'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/SHA256SUMS.txt',
      canInstallOta: true,
      releaseName: 'Tuck 0.2.0',
      releaseNotes: '- שיפורי יציבות\n- בדיקת עדכונים',
      publishedAt: '2026-12-30T08:00:00Z',
      checkedAt: 1_770_000_000_000,
    })
  })

  it('disables canInstallOta when caller flag is false or zip/checksums are missing', async () => {
    const fetchMissingChecksums = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v0.2.0',
          html_url: 'https://github.com/tomslutsky/tuck/releases/tag/v0.2.0',
          assets: [
            {
              name: 'Tuck-0.2.0-universal.zip',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-universal.zip',
            },
          ],
        }),
        { status: 200 },
      ),
    )

    const result = await checkGitHubReleaseUpdate({
      currentVersion: '0.1.0',
      fetchFn: fetchMissingChecksums,
      now: fixedNow,
      canInstallOta: true,
    })

    expect(result.zipUrl).toBe(
      'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-universal.zip',
    )
    expect(result.zipFileName).toBe('Tuck-0.2.0-universal.zip')
    expect(result.checksumsUrl).toBeNull()
    expect(result.canInstallOta).toBe(false)
  })

  it('falls back to any .dmg asset and then html_url', async () => {
    const fetchAnyDmg = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v0.2.0',
          html_url: 'https://github.com/tomslutsky/tuck/releases/tag/v0.2.0',
          assets: [
            {
              name: 'Tuck-0.2.0-universal.dmg',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-universal.dmg',
            },
          ],
        }),
        { status: 200 },
      ),
    )

    const withDmg = await checkGitHubReleaseUpdate({
      currentVersion: '0.1.0',
      fetchFn: fetchAnyDmg,
      now: fixedNow,
      platform: 'darwin',
    })
    expect(withDmg.downloadUrl).toBe(
      'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-universal.dmg',
    )

    const fetchNoDmg = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v0.2.0',
          html_url: 'https://github.com/tomslutsky/tuck/releases/tag/v0.2.0',
          assets: [],
        }),
        { status: 200 },
      ),
    )

    const withoutDmg = await checkGitHubReleaseUpdate({
      currentVersion: '0.1.0',
      fetchFn: fetchNoDmg,
      now: fixedNow,
    })
    expect(withoutDmg.downloadUrl).toBe(
      'https://github.com/tomslutsky/tuck/releases/tag/v0.2.0',
    )
  })

  it('reports up-to-date when current version matches or exceeds latest', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v0.1.0',
          html_url: 'https://github.com/tomslutsky/tuck/releases/tag/v0.1.0',
          assets: [],
        }),
        { status: 200 },
      ),
    )

    const result = await checkGitHubReleaseUpdate({
      currentVersion: '0.1.0',
      fetchFn,
      now: fixedNow,
    })

    expect(result.updateAvailable).toBe(false)
    expect(result.latestVersion).toBe('0.1.0')
    expect(result.error).toBeUndefined()
  })

  it('handles 404 gracefully without an error when no releases exist yet', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Not Found', { status: 404 }))

    const result = await checkGitHubReleaseUpdate({
      currentVersion: '0.1.0',
      fetchFn,
      now: fixedNow,
    })

    expect(result).toEqual({
      currentVersion: '0.1.0',
      latestVersion: null,
      updateAvailable: false,
      releaseUrl: null,
      downloadUrl: null,
      zipUrl: null,
      zipFileName: null,
      checksumsUrl: null,
      canInstallOta: false,
      releaseName: null,
      releaseNotes: null,
      publishedAt: null,
      checkedAt: 1_770_000_000_000,
    })
    expect(result.error).toBeUndefined()
  })

  it('strips untrusted releaseUrl and downloadUrl values', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v0.3.0',
          html_url: 'https://evil.example/releases/v0.3.0',
          assets: [
            {
              name: 'Tuck-0.3.0-arm64.dmg',
              browser_download_url: 'https://evil.example/Tuck-0.3.0-arm64.dmg',
            },
          ],
        }),
        { status: 200 },
      ),
    )

    const result = await checkGitHubReleaseUpdate({
      currentVersion: '0.1.0',
      fetchFn,
      now: fixedNow,
    })

    expect(result.updateAvailable).toBe(true)
    expect(result.releaseUrl).toBeNull()
    expect(result.downloadUrl).toBeNull()
  })

  it('picks .exe installer (excluding .blockmap) and disables OTA on win32', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v0.2.0',
          html_url: 'https://github.com/tomslutsky/tuck/releases/tag/v0.2.0',
          assets: [
            {
              name: 'Tuck-0.2.0-arm64.dmg',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-arm64.dmg',
            },
            {
              name: 'Tuck-Setup-0.2.0.exe.blockmap',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-Setup-0.2.0.exe.blockmap',
            },
            {
              name: 'Tuck-Setup-0.2.0.exe',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-Setup-0.2.0.exe',
            },
            {
              name: 'Tuck-0.2.0-arm64-mac.zip',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-0.2.0-arm64-mac.zip',
            },
            {
              name: 'SHA256SUMS.txt',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/SHA256SUMS.txt',
            },
          ],
        }),
        { status: 200 },
      ),
    )

    const result = await checkGitHubReleaseUpdate({
      currentVersion: '0.1.0',
      fetchFn,
      now: fixedNow,
      canInstallOta: true,
      platform: 'win32',
    })

    expect(result.updateAvailable).toBe(true)
    expect(result.downloadUrl).toBe(
      'https://github.com/tomslutsky/tuck/releases/download/v0.2.0/Tuck-Setup-0.2.0.exe',
    )
    expect(result.canInstallOta).toBe(false)
  })

  it('falls back to releaseUrl on win32 instead of offering a macOS .dmg', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v0.5.1',
          html_url: 'https://github.com/tomslutsky/tuck/releases/tag/v0.5.1',
          assets: [
            {
              name: 'Tuck-0.5.1-arm64.dmg',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.5.1/Tuck-0.5.1-arm64.dmg',
            },
            {
              name: 'Tuck-0.5.1-arm64-mac.zip',
              browser_download_url:
                'https://github.com/tomslutsky/tuck/releases/download/v0.5.1/Tuck-0.5.1-arm64-mac.zip',
            },
          ],
        }),
        { status: 200 },
      ),
    )

    const result = await checkGitHubReleaseUpdate({
      currentVersion: '0.5.0',
      fetchFn,
      now: fixedNow,
      canInstallOta: true,
      platform: 'win32',
    })

    expect(result.updateAvailable).toBe(true)
    expect(result.downloadUrl).toBe(
      'https://github.com/tomslutsky/tuck/releases/tag/v0.5.1',
    )
    expect(result.canInstallOta).toBe(false)
  })

  it('surfaces HTTP and network failures cleanly without throwing', async () => {
    const fetchHttpErr = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Rate limited', { status: 403 }))

    const httpResult = await checkGitHubReleaseUpdate({
      currentVersion: '0.1.0',
      fetchFn: fetchHttpErr,
      now: fixedNow,
    })
    expect(httpResult.updateAvailable).toBe(false)
    expect(httpResult.error).toContain('403')

    const fetchNetworkErr = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('network offline'))

    const netResult = await checkGitHubReleaseUpdate({
      currentVersion: '0.1.0',
      fetchFn: fetchNetworkErr,
      now: fixedNow,
    })
    expect(netResult.updateAvailable).toBe(false)
    expect(netResult.error).toBe('network offline')
  })
})
