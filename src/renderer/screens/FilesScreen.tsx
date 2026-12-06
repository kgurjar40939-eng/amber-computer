import { ChevronRight, FileText, Folder, FolderOpen, MessageSquare, Plus, Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FileContent, FileEntry } from '@shared/types'
import { Markdown } from '../components/Markdown'
import { Card, errorText, formatBytes, formatWhen, Notice, PageHead, Progress } from '../components/ui'
import { onAmberEvent, useStore } from '../store'

const nameOf = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p

export function FilesScreen() {
  const settings = useStore((s) => s.settings)
  const attachDocument = useStore((s) => s.attachDocument)
  const setScreen = useStore((s) => s.setScreen)
  const setTarget = useStore((s) => s.setTarget)
  const newConversation = useStore((s) => s.newConversation)
  const grants = settings.files.grants
  const [folder, setFolder] = useState<string | null>(grants[0] ?? null)
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [file, setFile] = useState<FileContent | null>(null)
  const [summary, setSummary] = useState<string | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (folder && !grants.some((g) => folder.toLowerCase().startsWith(g.toLowerCase()))) setFolder(grants[0] ?? null)
    if (!folder && grants[0]) setFolder(grants[0])
  }, [grants, folder])

  useEffect(() => {
    if (!folder) {
      setEntries([])
      return
    }
    setError(null)
    window.amber.files.list(folder).then(setEntries).catch((e) => setError(errorText(e)))
  }, [folder])

  useEffect(
    () =>
      onAmberEvent((event) => {
        if (event.type === 'files:summary') setProgress({ done: event.done, total: event.total })
      }),
    [],
  )

  const run = async (fn: () => Promise<void>): Promise<void> => {
    setError(null)
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const open = (entry: FileEntry): void => {
    if (entry.kind === 'folder') {
      setFolder(entry.path)
      setFile(null)
      setSummary(null)
      return
    }
    void run(async () => {
      setSummary(null)
      setFile(await window.amber.files.read(entry.path))
    })
  }

  const grant = grants.find((g) => folder?.toLowerCase().startsWith(g.toLowerCase()))
  const crumbs = folder && grant ? [grant, ...folder.slice(grant.length).split(/[\\/]/).filter(Boolean)] : []

  return (
    <div className="page">
      <PageHead
        title="Files"
        hint="Read, summarise and ask about documents, code and PDFs. Amber never changes or deletes your files."
        actions={
          <button type="button" className="btn primary" onClick={() => void run(async () => void (await window.amber.files.addGrant(null)))}>
            <Plus aria-hidden /> Choose a folder
          </button>
        }
      />
      {error && <Notice kind="error">{error}</Notice>}

      <Card title="Your folders" hint="Amber can only open files inside these. Automation uses the same list. System folders and whole drives can't be added.">
        {grants.length === 0 ? (
          <p className="muted">No folders yet. Choose one to start, for example Documents\Work.</p>
        ) : (
          <div className="list">
            {grants.map((g) => (
              <div key={g} className={`list-item clickable${grant === g ? ' active' : ''}`} onClick={() => setFolder(g)}>
                <FolderOpen size={16} aria-hidden />
                <div className="grow">
                  <div className="title">{nameOf(g)}</div>
                  <div className="muted small">{g}</div>
                </div>
                <button
                  type="button"
                  className="btn ghost icon"
                  aria-label={`Remove ${g}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    void run(async () => void (await window.amber.files.removeGrant(g)))
                  }}
                >
                  <X aria-hidden />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {folder && (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <Card>
            <div className="row small" aria-label="Folder path">
              {crumbs.map((c, i) => (
                <span key={`${c}-${i}`} className="row" style={{ gap: 4 }}>
                  {i > 0 && <ChevronRight size={12} aria-hidden />}
                  <button
                    type="button"
                    className="btn ghost"
                    style={{ padding: '2px 4px' }}
                    onClick={() => setFolder(i === 0 ? grant! : `${grant}\\${crumbs.slice(1, i + 1).join('\\')}`)}
                  >
                    {i === 0 ? nameOf(c) : c}
                  </button>
                </span>
              ))}
            </div>
            {entries.length === 0 ? (
              <p className="muted small">No readable files here.</p>
            ) : (
              <div className="list">
                {entries.map((e) => (
                  <div key={e.path} className="list-item clickable" onClick={() => open(e)}>
                    {e.kind === 'folder' ? <Folder size={16} aria-hidden /> : <FileText size={16} aria-hidden />}
                    <div className="grow">
                      <div className="title">{e.name}</div>
                      {e.kind !== 'folder' && (
                        <div className="muted small">
                          {formatBytes(e.sizeBytes)}, changed {formatWhen(e.modifiedAt)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            title={file ? file.name : 'Preview'}
            hint={
              file
                ? `${file.kind === 'pdf' ? `PDF with ${file.pages} ${file.pages === 1 ? 'page' : 'pages'}` : 'Text file'}${file.truncated ? '. Very long, so only the first part was read.' : ''}`
                : 'Pick a file on the left to read it here.'
            }
          >
            {file && (
              <>
                <div className="row">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        setProgress(null)
                        setSummary(await window.amber.files.summarise(file.path))
                      })
                    }
                  >
                    <Sparkles aria-hidden /> {busy && !summary ? 'Summarising…' : 'Summarise'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      void run(async () => {
                        const doc = await window.amber.files.extract(file.path)
                        newConversation()
                        setTarget('amber')
                        attachDocument({ name: file.name, ...doc })
                        setScreen('chat')
                      })
                    }
                  >
                    <MessageSquare aria-hidden /> Ask about it in chat
                  </button>
                </div>
                {busy && progress && progress.total > 1 && <Progress value={progress.done / progress.total} />}
                {summary && (
                  <div className="message-body selectable">
                    <Markdown text={summary} />
                  </div>
                )}
                {file.text.trim() ? (
                  <pre className="code-block selectable">{file.text.slice(0, 6000)}{file.text.length > 6000 ? '\n…' : ''}</pre>
                ) : (
                  <Notice kind="warn">No text found. Scanned PDFs (pictures of pages) have no text layer to read.</Notice>
                )}
              </>
            )}
          </Card>
        </div>
      )}
      {!settings.ai.allowCloudForPrivate && settings.ai.mode !== 'local' && (
        <p className="muted small">File contents are only read by the model on this computer. You can change this in Settings › AI models.</p>
      )}
    </div>
  )
}
