import { writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { app, dialog, type BrowserWindow, type OpenDialogOptions, type SaveDialogOptions } from 'electron'
import { logActivity } from '../storage/db'
import { conversationPdf } from '../windows'
import { getConversation } from './conversations'
import { writeNewFile } from './exportFiles'
import { conversationDocx, conversationMarkdown, safeFileName } from './exportFormats'
import { isTemporary } from './temporary'

/**
 * Asks where to save a chat, then writes it in the format of the file name you chose: PDF (laid
 * out like the chat, with formulas and code), Word (.docx) or Markdown. Null if you cancelled.
 */
export async function exportConversation(id: string, parent: BrowserWindow | null): Promise<string | null> {
  const data = getConversation(id)
  if (!data) throw new Error('That conversation no longer exists')
  const options: SaveDialogOptions = {
    title: 'Export chat',
    defaultPath: join(app.getPath('documents'), `${safeFileName(data.conversation.title)}.pdf`),
    filters: [
      { name: 'PDF', extensions: ['pdf'] },
      { name: 'Word document', extensions: ['docx'] },
      { name: 'Markdown', extensions: ['md'] },
    ],
  }
  const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null
  const path = result.filePath
  const ext = extname(path).toLowerCase()
  let bytes: Buffer
  if (ext === '.pdf') bytes = await conversationPdf(id)
  else if (ext === '.docx') bytes = await conversationDocx(data)
  else if (ext === '.md' || ext === '.markdown') bytes = Buffer.from(conversationMarkdown(data), 'utf8')
  else throw new Error('Save it as PDF (.pdf), Word (.docx) or Markdown (.md)')
  await writeFile(path, bytes)
  // A temporary chat's title comes from its first message, so it stays out of the log.
  const what = isTemporary(id) ? 'a temporary chat' : `"${data.conversation.title}"`
  logActivity('export', `Exported ${what} as ${ext.slice(1).toUpperCase()}`)
  return path
}

/** Asks for a folder, then writes one Markdown file per chat into it (never replacing a file). Null if cancelled. */
export async function exportConversations(ids: string[], parent: BrowserWindow | null): Promise<{ folder: string; count: number } | null> {
  const chats = ids.map((id) => getConversation(id)).filter((c) => c !== null)
  if (chats.length === 0) throw new Error('Choose at least one chat')
  const options: OpenDialogOptions = { title: `Export ${chats.length === 1 ? '1 chat' : `${chats.length} chats`} as Markdown`, properties: ['openDirectory', 'createDirectory'] }
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
  const folder = result.filePaths[0]
  if (result.canceled || !folder) return null
  for (const data of chats) await writeNewFile(folder, safeFileName(data.conversation.title), '.md', conversationMarkdown(data))
  logActivity('export', `Exported ${chats.length} chats as Markdown to ${folder}`)
  return { folder, count: chats.length }
}
