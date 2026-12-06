import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/settings'

describe('normalizeSettings', () => {
  it('returns the defaults for garbage input', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings('nonsense')).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings({ window: 'tiny' })).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps valid values and drops unknown keys', () => {
    const result = normalizeSettings({ closeToTray: false, launchAtLogin: true, bogus: 1 })
    expect(result.closeToTray).toBe(false)
    expect(result.launchAtLogin).toBe(true)
    expect('bogus' in result).toBe(false)
  })

  it('rejects a window that is too small or has a stray position', () => {
    const result = normalizeSettings({ window: { width: 100, height: 2000.4, x: 10 } })
    expect(result.window).toEqual({ width: 1200, height: 2000, maximized: false })
  })

  it('keeps a complete window position', () => {
    const result = normalizeSettings({ window: { width: 1300, height: 800, x: 20, y: 30, maximized: true } })
    expect(result.window).toEqual({ width: 1300, height: 800, x: 20, y: 30, maximized: true })
  })
})
