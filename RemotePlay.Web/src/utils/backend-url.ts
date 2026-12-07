export const BACKEND_URL_STORAGE_KEY = 'remote_play_backend_url'
export const BACKEND_URL_CHANGED_EVENT = 'remote-play:backend-url-changed'

/**
 * Normalize a user-supplied backend server URL (strips trailing slash and trailing /api).
 * Examples:
 *  - "https://abc.trycloudflare.com/api/" -> "https://abc.trycloudflare.com"
 *  - "http://192.168.68.101:5196/" -> "http://192.168.68.101:5196"
 */
export function normalizeBackendOrigin(raw: string | null | undefined): string {
  if (!raw) return ''
  let trimmed = raw.trim()
  if (!trimmed) return ''

  // Add protocol if user typed bare IP:port or hostname
  if (!/^https?:\/\//i.test(trimmed)) {
    const isLocalIp =
      /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?(\/|$)/i.test(
        trimmed
      )
    trimmed = `${isLocalIp ? 'http' : 'https'}://${trimmed}`
  }

  try {
    const parsed = new URL(trimmed)
    parsed.pathname = parsed.pathname.replace(/\/+$/, '').replace(/\/api$/i, '')
    parsed.search = ''
    parsed.hash = ''
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return trimmed.replace(/\/+$/, '').replace(/\/api$/i, '')
  }
}

/**
 * Capture `?backend=...` from window.location.search or hash query string (e.g. `#/login?backend=...`)
 * and persist it to localStorage automatically.
 */
export function captureBackendUrlFromLocation(): string | null {
  if (typeof window === 'undefined') return null

  try {
    const searchParams = new URLSearchParams(window.location.search)
    let param = searchParams.get('backend') || searchParams.get('server')

    if (!param && window.location.hash.includes('?')) {
      const queryPart = window.location.hash.slice(window.location.hash.indexOf('?') + 1)
      const hashParams = new URLSearchParams(queryPart)
      param = hashParams.get('backend') || hashParams.get('server')
    }

    if (param) {
      const normalized = setStoredBackendUrl(param)
      return normalized || null
    }
  } catch {
    // ignore URL parse issues
  }

  return null
}

export function getStoredBackendUrl(): string {
  if (typeof window === 'undefined') return ''
  try {
    return normalizeBackendOrigin(window.localStorage.getItem(BACKEND_URL_STORAGE_KEY))
  } catch {
    return ''
  }
}

export function setStoredBackendUrl(rawUrl: string): string {
  if (typeof window === 'undefined') return ''
  const normalized = normalizeBackendOrigin(rawUrl)
  try {
    if (normalized) {
      window.localStorage.setItem(BACKEND_URL_STORAGE_KEY, normalized)
    } else {
      window.localStorage.removeItem(BACKEND_URL_STORAGE_KEY)
    }
    window.dispatchEvent(new CustomEvent(BACKEND_URL_CHANGED_EVENT, { detail: normalized }))
  } catch {
    // ignore storage errors
  }
  return normalized
}

export function isGitHubPagesHost(): boolean {
  if (typeof window === 'undefined') return false
  return window.location.hostname.toLowerCase().endsWith('.github.io')
}

export function isStaticOnlyHostWithoutBackend(): boolean {
  if (!isGitHubPagesHost()) return false
  const stored = getStoredBackendUrl()
  const envUrl = import.meta.env.VITE_API_BASE_URL
  return !stored && !envUrl
}

/**
 * Dynamically resolve the API base URL (ending in `/api`) at request time.
 */
export function getApiBaseUrl(): string {
  const stored = getStoredBackendUrl()
  if (stored) {
    return `${stored}/api`
  }

  const envUrl = import.meta.env.VITE_API_BASE_URL
  if (envUrl) {
    const normalizedEnv = normalizeBackendOrigin(envUrl)
    if (normalizedEnv && /^https?:\/\//i.test(normalizedEnv)) {
      return `${normalizedEnv}/api`
    }
    return String(envUrl).replace(/\/+$/, '')
  }

  return '/api'
}

/**
 * Dynamically resolve a SignalR hub URL (`/hubs/<hubName>`) at connect time.
 */
export function getHubUrl(hubName: 'controller' | 'streaming' | 'device-status'): string {
  const stored = getStoredBackendUrl()
  if (stored) {
    return `${stored}/hubs/${hubName}`
  }

  const envUrl = import.meta.env.VITE_API_BASE_URL
  if (envUrl && typeof window !== 'undefined') {
    const resolved = new URL(envUrl, window.location.origin)
    resolved.pathname = resolved.pathname.replace(/\/api\/?$/i, '/')
    return new URL(`hubs/${hubName}`, resolved).toString()
  }

  if (typeof window !== 'undefined') {
    return `${window.location.origin}/hubs/${hubName}`
  }

  return `/hubs/${hubName}`
}

export interface BackendConnectionTestResult {
  ok: boolean
  message: string
  normalizedOrigin: string
  lanIps?: string[]
}

export async function testBackendConnection(
  candidateOrigin?: string
): Promise<BackendConnectionTestResult> {
  const origin =
    candidateOrigin !== undefined ? normalizeBackendOrigin(candidateOrigin) : getStoredBackendUrl()

  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    origin.startsWith('http://')
  ) {
    return {
      ok: false,
      normalizedOrigin: origin,
      message:
        'This site is loaded over HTTPS (GitHub Pages), so Safari blocks plain http:// links. Paste the https://....trycloudflare.com link shown in Start-PS5-RemotePlay on your PC.',
    }
  }

  const targetInfoUrl = origin ? `${origin}/api/system/info` : '/api/system/info'
  const fallbackHealthUrl = origin ? `${origin}/health` : '/health'

  try {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 6000)
    try {
      const res = await fetch(targetInfoUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
      if (res.ok) {
        const json = await res.json().catch(() => null)
        const lanIps: string[] | undefined = json?.data?.lanIps || json?.lanIps
        const ipNote = lanIps && lanIps.length > 0 ? ` (PC LAN IP: ${lanIps.join(', ')})` : ''
        return {
          ok: true,
          normalizedOrigin: origin,
          lanIps,
          message: `Connected to PC backend${ipNote}`,
        }
      }

      const healthRes = await fetch(fallbackHealthUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
      if (healthRes.ok) {
        return {
          ok: true,
          normalizedOrigin: origin,
          message: 'Connected to PC backend',
        }
      }

      return {
        ok: false,
        normalizedOrigin: origin,
        message: `Backend returned HTTP ${res.status}. Make sure Start-PS5-RemotePlay.bat is running on your PC.`,
      }
    } finally {
      window.clearTimeout(timeout)
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      ok: false,
      normalizedOrigin: origin,
      message: origin
        ? `Could not reach ${origin} (${msg}). Check that Start-PS5-RemotePlay.bat is running on your PC.`
        : 'No PC Backend URL configured yet. Run Start-PS5-RemotePlay.bat on your PC and paste the HTTPS tunnel URL.',
    }
  }
}
