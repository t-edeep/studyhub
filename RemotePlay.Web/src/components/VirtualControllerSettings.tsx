import { useEffect, useState } from 'react'
import {
  CONTROLLER_OVERLAY_STORAGE_KEY,
  DEFAULT_CONTROLLER_OVERLAY,
  loadControllerOverlay,
  saveControllerOverlay,
  type ControllerOverlaySettings,
} from '@/utils/controller-overlay'
import { supabase } from '@/lib/supabase'

interface Props {
  open: boolean
  onClose: () => void
}

export function VirtualControllerSettings({ open, onClose }: Props) {
  const [settings, setSettings] = useState<ControllerOverlaySettings>(loadControllerOverlay)

  useEffect(() => {
    if (!open) return
    setSettings(loadControllerOverlay())
    const client = supabase
    if (client) {
      void client.auth.getUser().then(async ({ data }) => {
        if (!data.user) return
        const { data: profile } = await client
          .from('remote_play_profiles')
          .select('controller_overlay')
          .eq('user_id', data.user.id)
          .maybeSingle()
        if (profile?.controller_overlay && typeof profile.controller_overlay === 'object') {
          const saved = profile.controller_overlay as Partial<ControllerOverlaySettings>
          setSettings((current) => ({
            ...current,
            ...saved,
          }))
        }
      })
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    saveControllerOverlay(settings)
    const client = supabase
    if (client) {
      void client.auth.getUser().then(({ data }) => {
        if (!data.user) return
        void client.from('remote_play_profiles').upsert({
          user_id: data.user.id,
          controller_overlay: settings,
          updated_at: new Date().toISOString(),
        })
      })
    }
  }, [open, settings])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === CONTROLLER_OVERLAY_STORAGE_KEY) setSettings(loadControllerOverlay())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  if (!open) return null

  const update = (key: keyof ControllerOverlaySettings, value: number) =>
    setSettings((current) => ({ ...current, [key]: value }))

  return (
    <div className="fixed inset-0 z-[220] flex items-end justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-950/95 p-5 text-white shadow-2xl backdrop-blur-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">Virtual controller</h2>
          <button type="button" className="min-h-10 min-w-10" onClick={onClose} aria-label="Close controller settings">X</button>
        </div>

        {([
          ['scale', 'Overall size', 0.75, 1.25, 0.05],
          ['opacity', 'Opacity', 0.25, 1, 0.05],
          ['stickSize', 'Analog stick size', 92, 150, 4],
          ['buttonSize', 'Face button size', 40, 72, 2],
        ] as const).map(([key, label, min, max, step]) => (
          <label key={key} className="mb-4 block text-sm">
            <span className="mb-2 flex justify-between"><span>{label}</span><b>{settings[key]}</b></span>
            <input
              className="w-full accent-blue-500"
              type="range"
              min={min}
              max={max}
              step={step}
              value={settings[key]}
              onChange={(event) => update(key, Number(event.target.value))}
            />
          </label>
        ))}

        <button
          type="button"
          className="mb-3 w-full rounded-lg border border-white/15 px-4 py-3"
          onClick={() => setSettings(DEFAULT_CONTROLLER_OVERLAY)}
        >
          Reset
        </button>
        <button type="button" className="w-full rounded-lg bg-blue-600 px-4 py-3 font-semibold" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  )
}
