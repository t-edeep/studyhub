import { describe, expect, it } from 'vitest'
import { clampNumber, DEFAULT_CONTROLLER_OVERLAY } from './controller-overlay'
import { normalizeBackendOrigin } from './backend-url'

describe('controller overlay limits', () => {
  it('clamps invalid or extreme values', () => {
    expect(clampNumber(0.1, 0.75, 1.25, 1)).toBe(0.75)
    expect(clampNumber(2, 0.75, 1.25, 1)).toBe(1.25)
    expect(clampNumber(Number.NaN, 0.25, 1, 0.72)).toBe(0.72)
  })

  it('provides conservative iPad defaults', () => {
    expect(DEFAULT_CONTROLLER_OVERLAY.scale).toBe(1)
    expect(DEFAULT_CONTROLLER_OVERLAY.opacity).toBeGreaterThanOrEqual(0.25)
    expect(DEFAULT_CONTROLLER_OVERLAY.stickSize).toBeGreaterThanOrEqual(92)
  })
})

describe('backend origin normalization for GitHub Pages -> PC tunnel', () => {
  it('strips trailing slashes and /api suffix', () => {
    expect(normalizeBackendOrigin('https://demo.trycloudflare.com/api/')).toBe(
      'https://demo.trycloudflare.com'
    )
    expect(normalizeBackendOrigin('http://192.168.68.101:5196/')).toBe(
      'http://192.168.68.101:5196'
    )
    expect(normalizeBackendOrigin('demo.trycloudflare.com')).toBe(
      'https://demo.trycloudflare.com'
    )
    expect(normalizeBackendOrigin('192.168.68.101:5196')).toBe(
      'http://192.168.68.101:5196'
    )
  })
})
