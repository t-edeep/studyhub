import { useEffect, useState } from 'react'
import { Server, CheckCircle2, AlertCircle, Loader2, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  BACKEND_URL_CHANGED_EVENT,
  getStoredBackendUrl,
  isGitHubPagesHost,
  setStoredBackendUrl,
  testBackendConnection,
} from '@/utils/backend-url'

interface BackendServerBarProps {
  compact?: boolean
}

export function BackendServerBar({ compact = false }: BackendServerBarProps) {
  const [urlInput, setUrlInput] = useState<string>(() => getStoredBackendUrl())
  const [isTesting, setIsTesting] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null)
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    if (!compact) return true
    if (isGitHubPagesHost() && !getStoredBackendUrl()) return true
    return false
  })

  useEffect(() => {
    const sync = () => {
      const latest = getStoredBackendUrl()
      setUrlInput(latest)
    }
    window.addEventListener(BACKEND_URL_CHANGED_EVENT, sync)
    return () => window.removeEventListener(BACKEND_URL_CHANGED_EVENT, sync)
  }, [])

  useEffect(() => {
    const existing = getStoredBackendUrl()
    if (existing || !isGitHubPagesHost()) {
      setIsTesting(true)
      testBackendConnection(existing || undefined)
        .then((res) => setStatus({ ok: res.ok, message: res.message }))
        .finally(() => setIsTesting(false))
    }
  }, [])

  const handleSaveAndTest = async () => {
    const saved = setStoredBackendUrl(urlInput)
    setUrlInput(saved)
    setIsTesting(true)
    try {
      const result = await testBackendConnection(saved)
      setStatus({ ok: result.ok, message: result.message })
    } finally {
      setIsTesting(false)
    }
  }

  const handleReset = () => {
    setStoredBackendUrl('')
    setUrlInput('')
    setStatus(null)
  }

  return (
    <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/60 dark:bg-slate-900/80 p-3.5 text-left space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Server className="h-4 w-4 text-blue-600 dark:text-blue-400 flex-shrink-0" />
          <span className="text-xs font-semibold text-gray-900 dark:text-gray-100 truncate">
            PC Backend Connection
          </span>
          {isTesting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500 flex-shrink-0" />
          ) : status?.ok ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3 w-3" />
              Online
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
              <AlertCircle className="h-3 w-3" />
              Setup Required
            </span>
          )}
        </div>
        {compact && (
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline flex-shrink-0"
          >
            {isExpanded ? 'Hide' : 'Configure'}
          </button>
        )}
      </div>

      {status && (
        <p
          className={`text-xs leading-relaxed ${
            status.ok
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-amber-700 dark:text-amber-300'
          }`}
        >
          {status.message}
        </p>
      )}

      {isExpanded && (
        <div className="space-y-2 pt-1">
          <Label htmlFor="pc-backend-url" className="text-xs text-gray-700 dark:text-gray-300">
            PC Tunnel / Server URL (from <code className="font-mono">Start-PS5-RemotePlay.bat</code>)
          </Label>
          <div className="flex gap-2">
            <Input
              id="pc-backend-url"
              type="url"
              placeholder="https://xxxx.trycloudflare.com"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              className="h-9 text-xs bg-white dark:bg-gray-950"
            />
            <Button
              type="button"
              size="sm"
              onClick={handleSaveAndTest}
              disabled={isTesting}
              className="h-9 px-3 text-xs flex-shrink-0"
            >
              {isTesting ? 'Testing...' : 'Save & Test'}
            </Button>
            {urlInput && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReset}
                title="Clear custom URL"
                className="h-9 px-2.5 flex-shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
