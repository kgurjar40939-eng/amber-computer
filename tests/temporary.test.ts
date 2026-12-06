import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../src/shared/types'
import {
  addTemporaryImages,
  addTemporaryMessage,
  createTemporary,
  discardTemporary,
  isTemporary,
  removeTemporaryMessages,
  temporaryConversation,
  temporaryImage,
} from '../src/main/chat/temporary'

const message = (id: string, images: string[] = []): ChatMessage => ({
  id,
  conversationId: 't1',
  role: 'user',
  content: `message ${id}`,
  createdAt: 1,
  provider: null,
  model: null,
  via: 'text',
  target: 'amber',
  error: null,
  sources: [],
  memoriesUsed: 0,
  attachments: [],
  images,
  reasoning: '',
  starred: false,
  parentId: null,
  versionIds: [],
})

describe('temporary chats', () => {
  it('keep messages and pictures in memory until discarded', () => {
    createTemporary('t1', 'A secret', null)
    expect(isTemporary('t1')).toBe(true)
    const [pic] = addTemporaryImages('t1', [{ name: 'a.png', mime: 'image/png', data: 'iVBORw0KGgo=' }])
    addTemporaryMessage(message('m1', [pic]))
    addTemporaryMessage(message('m2'))
    const copy = temporaryConversation('t1')!
    expect(copy.conversation.messageCount).toBe(2)
    expect(temporaryImage(pic)).toEqual({ mime: 'image/png', data: 'iVBORw0KGgo=' })

    // Copies: changing what was returned does not change the chat.
    copy.messages[0].content = 'changed'
    expect(temporaryConversation('t1')!.messages[0].content).toBe('message m1')

    // A picture goes when the last message using it does.
    removeTemporaryMessages('t1', ['m1'])
    expect(temporaryImage(pic)).toBeNull()
    expect(temporaryConversation('t1')!.messages.map((m) => m.id)).toEqual(['m2'])

    discardTemporary('t1')
    expect(isTemporary('t1')).toBe(false)
    expect(temporaryConversation('t1')).toBeNull()
  })
})
