/** Replies being written right now, by conversation, so Stop can cancel them and nothing else starts meanwhile. */
export const active = new Map<string, AbortController>()

export function assertIdle(conversationId: string): void {
  if (active.has(conversationId)) throw new Error('Amber is still answering. Stop it first.')
}
