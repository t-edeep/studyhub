export interface ControllerOverlaySettings {
  scale: number
  opacity: number
  stickSize: number
  buttonSize: number
}

export const DEFAULT_CONTROLLER_OVERLAY: ControllerOverlaySettings = {
  scale: 1,
  opacity: 0.72,
  stickSize: 120,
  buttonSize: 52,
}

export const CONTROLLER_OVERLAY_STORAGE_KEY = 'remote-play.controller-overlay'
export const CONTROLLER_OVERLAY_UPDATED_EVENT = 'remote-play:controller-overlay-updated'

export function loadControllerOverlay(): ControllerOverlaySettings {
  if (typeof window === 'undefined') return DEFAULT_CONTROLLER_OVERLAY
  try {
    const raw = window.localStorage.getItem(CONTROLLER_OVERLAY_STORAGE_KEY)
    if (!raw) return DEFAULT_CONTROLLER_OVERLAY
    const value = JSON.parse(raw) as Partial<ControllerOverlaySettings>
    return {
      scale: clampNumber(value.scale, 0.75, 1.25, DEFAULT_CONTROLLER_OVERLAY.scale),
      opacity: clampNumber(value.opacity, 0.25, 1, DEFAULT_CONTROLLER_OVERLAY.opacity),
      stickSize: clampNumber(value.stickSize, 92, 150, DEFAULT_CONTROLLER_OVERLAY.stickSize),
      buttonSize: clampNumber(value.buttonSize, 40, 72, DEFAULT_CONTROLLER_OVERLAY.buttonSize),
    }
  } catch {
    return DEFAULT_CONTROLLER_OVERLAY
  }
}

export function saveControllerOverlay(settings: ControllerOverlaySettings): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(CONTROLLER_OVERLAY_STORAGE_KEY, JSON.stringify(settings))
  window.dispatchEvent(new CustomEvent(CONTROLLER_OVERLAY_UPDATED_EVENT, { detail: settings }))
}

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}
