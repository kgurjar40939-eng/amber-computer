// Versions of messages. Every message points at the one before it (its parent), so editing a
// message or rewriting a reply adds a sibling instead of replacing anything. The chat on screen
// is one path from the first message to the last. These are plain functions over a list of
// messages, used for saved chats and temporary chats alike.

export interface BranchNode {
  id: string
  parentId: string | null
  createdAt: number
}

/** The children of each message (the first messages under ''), oldest first; ties keep the list order. */
function childrenOf(nodes: BranchNode[]): Map<string, BranchNode[]> {
  const map = new Map<string, BranchNode[]>()
  for (const node of nodes) {
    const key = node.parentId ?? ''
    map.set(key, [...(map.get(key) ?? []), node])
  }
  // Array.prototype.sort is stable, so messages created in the same millisecond keep their order.
  for (const list of map.values()) list.sort((a, b) => a.createdAt - b.createdAt)
  return map
}

/** The ids from the first message down to this one. */
export function pathTo(nodes: BranchNode[], leafId: string): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const path: string[] = []
  for (let node = byId.get(leafId); node && path.length <= nodes.length; node = node.parentId ? byId.get(node.parentId) : undefined) {
    path.unshift(node.id)
  }
  return path
}

/** From a message, follow the newest reply or follow-up each time, to the end of that line. */
export function newestLeaf(nodes: BranchNode[], fromId: string): string {
  const children = childrenOf(nodes)
  let id = fromId
  for (let steps = 0; steps <= nodes.length; steps++) {
    const kids = children.get(id)
    if (!kids?.length) break
    id = kids[kids.length - 1].id
  }
  return id
}

/** A message and its other versions (the messages with the same parent), oldest first. */
export function versionsOf(nodes: BranchNode[], id: string): string[] {
  const node = nodes.find((n) => n.id === id)
  if (!node) return []
  return (childrenOf(nodes).get(node.parentId ?? '') ?? []).map((n) => n.id)
}

/** The path that shows a given version: the newest line that runs through it. */
export function pathShowing(nodes: BranchNode[], id: string): string[] {
  return pathTo(nodes, newestLeaf(nodes, id))
}
