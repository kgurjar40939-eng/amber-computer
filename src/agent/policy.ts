import type { Risk } from './types'

// The one place that decides whether a tool call may run, needs a human's approval, or is refused.
// Every tool call goes through authorize() in the loop. Irreversible tools always need approval:
// a policy can make Amber stricter, never weaker.

export interface Policy {
  /** Risk levels that need a human's approval before a tool runs ('irreversible' always does). */
  approvalFor: Risk[]
  /** Tools that may never run. */
  denied: string[]
  /** When set, only these tools may run (control tools such as finish always stay available). */
  allowed?: string[]
}

export const DEFAULT_POLICY: Policy = { approvalFor: ['irreversible'], denied: [] }

export type Decision = { kind: 'allow' } | { kind: 'approval' } | { kind: 'deny'; reason: string }

export function authorize(policy: Policy, tool: { name: string; risk: Risk }): Decision {
  if (policy.denied.includes(tool.name)) return { kind: 'deny', reason: `${tool.name} is not permitted by this job's policy` }
  if (policy.allowed && tool.risk !== 'control' && !policy.allowed.includes(tool.name)) {
    return { kind: 'deny', reason: `${tool.name} is not in the tools this job may use` }
  }
  if (tool.risk === 'irreversible' || policy.approvalFor.includes(tool.risk)) return { kind: 'approval' }
  return { kind: 'allow' }
}

/** True when the model should be offered this tool at all (refused tools are not shown to it). */
export const offered = (policy: Policy, tool: { name: string; risk: Risk }): boolean => authorize(policy, tool).kind !== 'deny'
