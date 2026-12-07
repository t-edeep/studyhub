import { getRefreshToken, saveAuthTokens } from '@/utils/auth-storage'
import { getApiBaseUrl } from '@/utils/backend-url'

export interface RefreshedAuthTokens {
  token: string
  refreshToken: string
  expiresAt?: string
  refreshExpiresAt?: string
  username?: string
  email?: string
}

type RefreshListener = (tokens: RefreshedAuthTokens) => void

let refreshPromise: Promise<RefreshedAuthTokens | null> | null = null
const listeners = new Set<RefreshListener>()

export function onAuthTokensRefreshed(listener: RefreshListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function notifyListeners(tokens: RefreshedAuthTokens) {
  listeners.forEach((listener) => {
    try {
      listener(tokens)
    } catch (error) {
      console.warn('auth refresh listener failed', error)
    }
  })
}

/**
 * 使用 refresh token 换取新的访问令牌。并发调用会合并为一次请求。
 */
export async function refreshAccessToken(): Promise<RefreshedAuthTokens | null> {
  if (refreshPromise) {
    return refreshPromise
  }

  refreshPromise = (async () => {
    const refreshToken = getRefreshToken()
    if (!refreshToken) {
      return null
    }

    try {
      const { supabase } = await import('@/lib/supabase')
      const storedAccessToken = localStorage.getItem('auth_token')
      const isSupabaseToken = (() => {
        if (!storedAccessToken) return false
        try {
          const payload = JSON.parse(atob(storedAccessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
          return typeof payload.iss === 'string' && payload.iss.includes('/auth/v1')
        } catch {
          return false
        }
      })()
      if (supabase && isSupabaseToken) {
        const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken })
        if (error || !data.session) return null
        const tokens: RefreshedAuthTokens = {
          token: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresAt: new Date(data.session.expires_at ? data.session.expires_at * 1000 : Date.now() + 3600000).toISOString(),
        }
        saveAuthTokens(tokens)
        notifyListeners(tokens)
        return tokens
      }

      const response = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refreshToken }),
      })

      const text = await response.text()
      if (!response.ok || !text) {
        return null
      }

      const data = JSON.parse(text)
      const payload = data?.data || data?.result || data
      const token = payload?.token
      const nextRefreshToken = payload?.refreshToken
      if (!token || !nextRefreshToken) {
        return null
      }

      const tokens: RefreshedAuthTokens = {
        token,
        refreshToken: nextRefreshToken,
        expiresAt: payload.expiresAt,
        refreshExpiresAt: payload.refreshExpiresAt,
        username: payload.username,
        email: payload.email,
      }

      saveAuthTokens(tokens)
      notifyListeners(tokens)
      return tokens
    } catch (error) {
      console.warn('刷新登录状态失败', error)
      return null
    } finally {
      refreshPromise = null
    }
  })()

  return refreshPromise
}
