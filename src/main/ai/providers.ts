import type { CloudProviderId } from '@shared/types'

// The online AI services Amber knows. Plain data with no Electron imports, so the agent core and
// the MCP server can use the same list as the desktop app (cloud.ts re-exports it).

export interface CloudDef {
  id: CloudProviderId
  name: string
  baseUrl: string
  protocol: 'openai' | 'anthropic'
  keyHelp: string
  needsFreeConfirmation: boolean
}

export const CLOUD: Record<CloudProviderId, CloudDef> = {
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    protocol: 'openai',
    keyHelp: 'openrouter.ai → Keys',
    needsFreeConfirmation: false,
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    protocol: 'openai',
    keyHelp: 'aistudio.google.com → Get API key',
    needsFreeConfirmation: true,
  },
  groq: {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    protocol: 'openai',
    keyHelp: 'console.groq.com → API Keys',
    needsFreeConfirmation: true,
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek Cloud',
    baseUrl: 'https://api.deepseek.com',
    protocol: 'openai',
    keyHelp: 'platform.deepseek.com → API keys',
    needsFreeConfirmation: false,
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    protocol: 'openai',
    keyHelp: 'platform.openai.com → API keys',
    needsFreeConfirmation: false,
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    protocol: 'anthropic',
    keyHelp: 'console.anthropic.com → API keys',
    needsFreeConfirmation: false,
  },
}
