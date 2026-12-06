import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { chatWithTools } from '../main/ai/toolChat'
import type { ModelFn } from './types'

// The real model for the agent: chatWithTools (Gemini first, Groq as fallback) with the keys given.
// Scripts and the MCP server read the keys from .env; the desktop app passes the keys saved in
// Settings and falls back to .env.

export interface Keys {
  gemini?: string | null
  groq?: string | null
}

/** Loads .env from a folder into process.env, if the file exists. Never prints the values. */
export function loadDotEnv(folder: string): void {
  const file = join(folder, '.env')
  if (existsSync(file)) process.loadEnvFile(file)
}

export function keysFromEnv(): Keys {
  return { gemini: process.env.GEMINI_API_KEY || null, groq: process.env.GROQ_API_KEY || null }
}

export function realModel(keys: Keys, log: (line: string) => void = () => undefined): ModelFn {
  if (!keys.gemini && !keys.groq) throw new Error('No API key: set GEMINI_API_KEY or GROQ_API_KEY in .env (or save a key in Settings › AI models)')
  return (messages, tools) => chatWithTools(messages, tools, { keys, log })
}
