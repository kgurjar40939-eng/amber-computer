import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { DEFAULT_SETTINGS, mergeSettings, normalizeSettings } from '@shared/settings'
import type { Settings, SettingsPatch } from '@shared/types'

let current: Settings = DEFAULT_SETTINGS
const listeners = new Set<(settings: Settings, previous: Settings) => void>()

const settingsFile = (): string => join(app.getPath('userData'), 'settings.json')

/** Reads settings.json once at start-up. A missing or damaged file means defaults. */
export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(readFileSync(settingsFile(), 'utf8')) as Record<string, unknown>
    // Someone who already used Amber before the welcome screen existed has set it up already.
    if (raw && typeof raw === 'object' && typeof raw.onboarded !== 'boolean') raw.onboarded = true
    current = normalizeSettings(raw)
  } catch {
    current = normalizeSettings(undefined)
  }
  return current
}

export function getSettings(): Settings {
  return current
}

/** Validates the patch, writes it to disk atomically and tells interested modules. */
export function updateSettings(patch: SettingsPatch | Record<string, unknown>): Settings {
  const previous = current
  current = mergeSettings(current, patch)
  const file = settingsFile()
  const temp = `${file}.tmp`
  writeFileSync(temp, JSON.stringify(current, null, 2), 'utf8')
  renameSync(temp, file)
  for (const listener of listeners) listener(current, previous)
  return current
}

export function onSettingsChanged(listener: (settings: Settings, previous: Settings) => void): void {
  listeners.add(listener)
}
