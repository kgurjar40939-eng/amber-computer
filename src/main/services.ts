import type { StatusInfo } from '@shared/types'

// Runtime state of the optional services, kept apart so modules can report it without
// importing each other.
const state: { voice: StatusInfo['voice']; hermes: StatusInfo['hermes'] } = {
  voice: 'off',
  hermes: 'not-installed',
}

let onChange: () => void = () => undefined

export function onServiceChange(listener: () => void): void {
  onChange = listener
}

export function setService<K extends keyof typeof state>(key: K, value: (typeof state)[K]): void {
  if (state[key] === value) return
  state[key] = value
  onChange()
}

export function services(): Readonly<typeof state> {
  return state
}
