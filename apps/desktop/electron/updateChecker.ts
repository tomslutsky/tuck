import type { AppUpdateInfo } from './agentTypes.ts'

export type { AppUpdateInfo }

export const GITHUB_RELEASES_REPO = 'tomslutsky/tuck'

const UPDATE_CHECK_TIMEOUT_MS = 8_000

interface ParsedSemver {
  major: number
  minor: number
  patch: number
  prerelease: Array<string>
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^v/i, '').split('+')[0] ?? ''
  if (!cleaned) return null

  const dashIdx = cleaned.indexOf('-')
  const corePart = dashIdx >= 0 ? cleaned.slice(0, dashIdx) : cleaned
  const prereleasePart = dashIdx >= 0 ? cleaned.slice(dashIdx + 1) : ''

  const coreSegments = corePart.split('.')
  if (coreSegments.length === 0 || coreSegments.length > 3) return null

  const nums = coreSegments.map((seg) => {
    if (!/^\d+$/.test(seg)) return Number.NaN
    return Number.parseInt(seg, 10)
  })
  if (nums.some((n) => !Number.isFinite(n))) return null

  const prerelease = prereleasePart
    ? prereleasePart.split('.').filter((part) => part.length > 0)
    : []

  return {
    major: nums[0] ?? 0,
    minor: nums[1] ?? 0,
    patch: nums[2] ?? 0,
    prerelease,
  }
}

function comparePrereleaseIdentifier(a: string, b: string) {
  const aIsNum = /^\d+$/.test(a)
  const bIsNum = /^\d+$/.test(b)

  if (aIsNum && bIsNum) {
    const diff = Number.parseInt(a, 10) - Number.parseInt(b, 10)
    return diff === 0 ? 0 : diff > 0 ? 1 : -1
  }
  // SemVer 2.0.0: numeric identifiers always have lower precedence than non-numeric.
  if (aIsNum) return -1
  if (bIsNum) return 1

  if (a === b) return 0
  return a > b ? 1 : -1
}

export function compareSemver(a: string, b: string) {
  const parsedA = parseSemver(a)
  const parsedB = parseSemver(b)

  if (!parsedA && !parsedB) return 0
  if (!parsedA) return -1
  if (!parsedB) return 1

  if (parsedA.major !== parsedB.major) {
    return parsedA.major > parsedB.major ? 1 : -1
  }
  if (parsedA.minor !== parsedB.minor) {
    return parsedA.minor > parsedB.minor ? 1 : -1
  }
  if (parsedA.patch !== parsedB.patch) {
    return parsedA.patch > parsedB.patch ? 1 : -1
  }

  const aPre = parsedA.prerelease
  const bPre = parsedB.prerelease
  if (aPre.length === 0 && bPre.length === 0) return 0
  if (aPre.length === 0) return 1
  if (bPre.length === 0) return -1

  const len = Math.max(aPre.length, bPre.length)
  for (let i = 0; i < len; i += 1) {
    const left = aPre[i]
    const right = bPre[i]
    if (left === undefined) return -1
    if (right === undefined) return 1
    const cmp = comparePrereleaseIdentifier(left, right)
    if (cmp !== 0) return cmp
  }

  return 0
}

export function isAllowedGitHubReleaseUrl(
  url: string,
  repo = GITHUB_RELEASES_REPO,
) {
  const requiredPrefix = `https://github.com/${repo}/`
  if (!url.startsWith(requiredPrefix)) return false
  try {
    const parsed = new URL(url)
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'github.com' &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.pathname.startsWith(`/${repo}/`)
    )
  } catch {
    return false
  }
}

interface GitHubReleaseAsset {
  name?: unknown
  browser_download_url?: unknown
}

interface GitHubReleaseResponse {
  tag_name?: unknown
  html_url?: unknown
  name?: unknown
  body?: unknown
  published_at?: unknown
  assets?: unknown
}

function pickDownloadUrl(
  assets: unknown,
  releaseUrl: string | null,
  repo: string,
) {
  if (!Array.isArray(assets)) return releaseUrl

  const validAssets = (assets as Array<GitHubReleaseAsset>)
    .filter(
      (asset): asset is { name: string; browser_download_url: string } =>
        typeof asset?.name === 'string' &&
        typeof asset?.browser_download_url === 'string' &&
        isAllowedGitHubReleaseUrl(asset.browser_download_url, repo),
    )

  const arm64Dmg = validAssets.find((asset) =>
    asset.name.toLowerCase().endsWith('arm64.dmg'),
  )
  if (arm64Dmg) return arm64Dmg.browser_download_url

  const anyDmg = validAssets.find((asset) =>
    asset.name.toLowerCase().endsWith('.dmg'),
  )
  if (anyDmg) return anyDmg.browser_download_url

  return releaseUrl
}

export interface CheckGitHubReleaseUpdateOptions {
  currentVersion: string
  repo?: string
  fetchFn?: typeof fetch
  now?: () => number
}

export async function checkGitHubReleaseUpdate(
  options: CheckGitHubReleaseUpdateOptions,
): Promise<AppUpdateInfo> {
  const repo = options.repo ?? GITHUB_RELEASES_REPO
  const fetchFn = options.fetchFn ?? fetch
  const checkedAt = (options.now ?? Date.now)()
  const currentVersion = options.currentVersion.trim().replace(/^v/i, '')

  const emptyBase: AppUpdateInfo = {
    currentVersion,
    latestVersion: null,
    updateAvailable: false,
    releaseUrl: null,
    downloadUrl: null,
    releaseName: null,
    releaseNotes: null,
    publishedAt: null,
    checkedAt,
  }

  try {
    const response = await fetchFn(
      `https://api.github.com/repos/${repo}/releases/latest`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Tuck-Desktop/${currentVersion || '0.0.0'}`,
        },
        signal: AbortSignal.timeout(UPDATE_CHECK_TIMEOUT_MS),
      },
    )

    if (response.status === 404) {
      return emptyBase
    }

    if (!response.ok) {
      return {
        ...emptyBase,
        error: `בדיקת העדכונים נכשלה (HTTP ${response.status}).`,
      }
    }

    const data = (await response.json()) as GitHubReleaseResponse
    const rawTag = typeof data.tag_name === 'string' ? data.tag_name.trim() : ''
    const latestVersion = rawTag ? rawTag.replace(/^v/i, '') : null

    const releaseUrl =
      typeof data.html_url === 'string' &&
      isAllowedGitHubReleaseUrl(data.html_url, repo)
        ? data.html_url
        : null

    const downloadUrl = pickDownloadUrl(data.assets, releaseUrl, repo)
    const releaseName =
      typeof data.name === 'string' && data.name.trim().length > 0
        ? data.name.trim()
        : null
    const releaseNotes =
      typeof data.body === 'string' && data.body.trim().length > 0
        ? data.body.trim()
        : null
    const publishedAt =
      typeof data.published_at === 'string' && data.published_at.trim().length > 0
        ? data.published_at.trim()
        : null

    const updateAvailable =
      latestVersion !== null && compareSemver(latestVersion, currentVersion) > 0

    return {
      currentVersion,
      latestVersion,
      updateAvailable,
      releaseUrl,
      downloadUrl,
      releaseName,
      releaseNotes,
      publishedAt,
      checkedAt,
    }
  } catch (error) {
    return {
      ...emptyBase,
      error:
        error instanceof Error
          ? error.message
          : 'לא ניתן לבדוק עדכונים כרגע.',
    }
  }
}
