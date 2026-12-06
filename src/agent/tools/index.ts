import type { ToolDef } from '../context'
import { DEFAULT_POLICY, offered, type Policy } from '../policy'
import type { ToolSpec } from '../types'
import { CONTROL_TOOLS } from './control'
import { READ_TOOLS } from './read'
import { WRITE_TOOLS } from './write'

// Every tool the agent can call, with its risk level:
// read (runs on its own), reversible (runs on its own, old value saved), irreversible (needs a
// human's approval, runs once), control (plan, specialists, ask a human, wait, finish).

export const TOOLS: ToolDef[] = [...READ_TOOLS, ...WRITE_TOOLS, ...CONTROL_TOOLS]

export const toolByName = (name: string): ToolDef | undefined => TOOLS.find((t) => t.name === name)

/**
 * The tools in the format the model API expects; the risk level is added to each description.
 * Tools the policy refuses are left out, so the model is never offered them.
 */
export function toolSpecs(policy: Policy = DEFAULT_POLICY): ToolSpec[] {
  return TOOLS.filter((t) => offered(policy, t)).map((t) => ({ name: t.name, description: `[${t.risk}] ${t.description}`, parameters: t.parameters }))
}

/** For the screen, the README and the MCP server: name, risk and description of each tool. */
export function describeTools(): { name: string; risk: string; description: string }[] {
  return TOOLS.map((t) => ({ name: t.name, risk: t.risk, description: t.description }))
}
