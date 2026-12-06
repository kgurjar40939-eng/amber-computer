import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'

// API keys live in one DPAPI-encrypted file. Keys never appear in settings.json,
// in logs, or in anything sent to the renderer.
type SecretMap = Record<string, string>

let cache: SecretMap | null = null
const secretsFile = (): string => join(app.getPath('userData'), 'secrets.bin')

async function load(): Promise<SecretMap> {
  if (cache) return cache
  try {
    const encrypted = await readFile(secretsFile())
    const { result } = await safeStorage.decryptStringAsync(encrypted)
    const parsed: unknown = JSON.parse(result)
    cache = typeof parsed === 'object' && parsed !== null ? (parsed as SecretMap) : {}
  } catch {
    cache = {}
  }
  return cache
}

async function save(map: SecretMap): Promise<void> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('Windows encryption (DPAPI) is not available, so Amber will not store keys')
  }
  const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(map))
  const temp = `${secretsFile()}.tmp`
  await writeFile(temp, encrypted)
  await rename(temp, secretsFile())
  cache = map
}

export async function getSecret(name: string): Promise<string | null> {
  return (await load())[name] ?? null
}

export async function hasSecret(name: string): Promise<boolean> {
  return Boolean((await load())[name])
}

export async function setSecret(name: string, value: string | null): Promise<void> {
  const map = { ...(await load()) }
  if (value) map[name] = value
  else delete map[name]
  await save(map)
}

export function forgetSecretCache(): void {
  cache = null
}
