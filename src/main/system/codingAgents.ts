import { execFile, spawn } from 'node:child_process'
import { clipboard } from 'electron'
import type { CodingAgent } from '@shared/types'
import { logActivity } from '../storage/db'
import { resolveGranted } from './permissions'

// Hand-offs only: Amber opens the agent you installed, in a folder you granted, with your
// prompt on the clipboard. It shares no keys or accounts, and never types into the agent.

const AGENTS: { id: CodingAgent['id']; name: string; command: string; note: string }[] = [
  { id: 'claude', name: 'Claude Code', command: 'claude', note: 'Needs a Claude subscription or Anthropic API credit; Amber shares no credentials.' },
  { id: 'codex', name: 'OpenAI Codex CLI', command: 'codex', note: 'Needs a ChatGPT plan or OpenAI API credit; Amber shares no credentials.' },
  { id: 'opencode', name: 'OpenCode', command: 'opencode', note: 'Open source; can use Ollama or free providers that you configure in OpenCode.' },
]

function which(command: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('where.exe', [command], { windowsHide: true, timeout: 5000 }, (error, stdout) => {
      resolve(error ? null : (stdout.split(/\r?\n/).find((l) => l.trim()) ?? null))
    })
  })
}

export async function codingAgents(): Promise<CodingAgent[]> {
  return Promise.all(
    AGENTS.map(async (a) => {
      const executable = await which(a.command)
      return { id: a.id, name: a.name, installed: executable !== null, executable, note: a.note }
    }),
  )
}

export async function handOff(id: CodingAgent['id'], folder: string, prompt: string): Promise<void> {
  const agent = AGENTS.find((a) => a.id === id)
  if (!agent) throw new Error('Unknown agent')
  if (!(await which(agent.command))) throw new Error(`${agent.name} is not installed`)
  const cwd = await resolveGranted(folder)
  clipboard.writeText(prompt)
  // A fixed command name only; the prompt never goes on a command line.
  // `start` takes a quoted window title first; Node quotes it because it contains a space.
  const child = spawn('cmd.exe', ['/c', 'start', 'Amber hand-off', 'powershell.exe', '-NoExit', '-Command', agent.command], {
    cwd,
    detached: true,
    stdio: 'ignore',
  })
  child.unref()
  logActivity('agents', `Opened ${agent.name} in ${cwd} (prompt copied to the clipboard)`)
}
