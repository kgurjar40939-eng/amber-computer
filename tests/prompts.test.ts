import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import type { SavedPrompt } from '../src/shared/types'
import { addPrompt, listPrompts, removePrompt, updatePrompt } from '../src/main/chat/prompts'
import { useDatabaseForTests } from '../src/main/storage/db'
import { firstBlank, matchPrompts, slashQuery } from '../src/renderer/lib/slash'

const prompt = (title: string, text: string): SavedPrompt => ({ id: title, title, text, createdAt: 0, updatedAt: 0 })

describe('the "/" menu', () => {
  it('opens only when the message box starts with / on one line', () => {
    expect(slashQuery('/')).toBe('')
    expect(slashQuery('/trans hin')).toBe('trans hin')
    expect(slashQuery('hello /x')).toBeNull()
    expect(slashQuery('/x\nmore')).toBeNull()
  })

  it('lists names starting with what you typed first, then other matches', () => {
    const list = [
      prompt('Summarise', 'Summarise this: {text}'),
      prompt('Translate to Hindi', 'Translate this into Hindi: {text}'),
      prompt('Make notes', 'Make study notes on {topic}'),
      prompt('Hindi letter', 'Write a letter'),
    ]
    expect(matchPrompts(list, '').map((p) => p.title)).toEqual(['Summarise', 'Translate to Hindi', 'Make notes', 'Hindi letter'])
    expect(matchPrompts(list, 'hin').map((p) => p.title)).toEqual(['Hindi letter', 'Translate to Hindi'])
    expect(matchPrompts(list, 'trans hin').map((p) => p.title)).toEqual(['Translate to Hindi'])
    expect(matchPrompts(list, 'study').map((p) => p.title)).toEqual(['Make notes'])
    expect(matchPrompts(list, 'zzz')).toEqual([])
  })

  it('finds the first blank so it can be typed over', () => {
    expect(firstBlank('Explain {topic} to {who}')).toEqual([8, 15])
    expect(firstBlank('No blanks here')).toEqual([14, 14])
    expect(firstBlank('Code like {} is not a blank, {this} is')).toEqual([29, 35])
  })
})

describe('saved prompts in the database', () => {
  beforeEach(() => useDatabaseForTests(new DatabaseSync(':memory:')))

  it('starts with the twelve starter prompts, in order', () => {
    const titles = listPrompts().map((p) => p.title)
    expect(titles).toHaveLength(12)
    expect(titles[0]).toBe('Explain simply')
    expect(titles).toContain('Leave application (Hindi)')
    expect(titles.at(-1)).toBe('Make a timetable')
    expect(listPrompts().find((p) => p.title === 'Summarise')!.text).toBe('Summarise this in five short bullet points:\n\n{text}')
  })

  it('adds, edits and deletes prompts', () => {
    const added = addPrompt('  Revise   chapter ', 'Quiz me on {chapter}')
    expect(added.title).toBe('Revise chapter')
    expect(listPrompts().at(-1)!.id).toBe(added.id)
    const edited = updatePrompt(added.id, { text: 'Quiz me on {chapter} with 5 questions' })
    expect(edited.title).toBe('Revise chapter')
    expect(edited.text).toBe('Quiz me on {chapter} with 5 questions')
    removePrompt('starter-01')
    removePrompt(added.id)
    expect(listPrompts().map((p) => p.title)).not.toContain('Explain simply')
    expect(listPrompts()).toHaveLength(11)
  })

  it('refuses an empty name or prompt', () => {
    expect(() => addPrompt(' ', 'text')).toThrow('Give the prompt a name')
    expect(() => addPrompt('Name', '  ')).toThrow('The prompt cannot be empty')
    expect(() => updatePrompt('missing', { title: 'x' })).toThrow('That prompt no longer exists')
  })
})
