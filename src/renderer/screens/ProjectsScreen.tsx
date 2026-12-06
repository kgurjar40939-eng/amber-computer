import { ArrowLeft, FileText, FolderKanban, MessageSquare, Plus, Trash, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ACCEPTED_EXTENSIONS, describeDocument } from '@shared/documents'
import type { Conversation, Project } from '@shared/types'
import { extractDocument } from '../lib/documents'
import { Card, errorText, formatWhen, Notice, PageHead } from '../components/ui'
import { useStore } from '../store'

function ProjectDetail({ project, onBack, onChange }: { project: Project; onBack(): void; onChange(p: Project | null): void }) {
  const newConversation = useStore((s) => s.newConversation)
  const setScreen = useStore((s) => s.setScreen)
  const setTarget = useStore((s) => s.setTarget)
  const openConversation = useStore((s) => s.openConversation)
  const [name, setName] = useState(project.name)
  const [instructions, setInstructions] = useState(project.instructions)
  const [chats, setChats] = useState<Conversation[]>([])
  const [reading, setReading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setName(project.name)
    setInstructions(project.instructions)
    void window.amber.projects.conversations(project.id).then(setChats)
  }, [project.id, project.name, project.instructions])

  const run = async (fn: () => Promise<void>): Promise<void> => {
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const addFiles = (files: FileList): void => {
    void run(async () => {
      for (const file of Array.from(files).slice(0, 10)) {
        setReading(file.name)
        try {
          const doc = await extractDocument(file, () => undefined, new AbortController().signal)
          onChange(await window.amber.projects.addDocument(project.id, { name: file.name, ...doc }))
        } finally {
          setReading(null)
        }
      }
    })
  }

  return (
    <div className="page">
      <button type="button" className="btn ghost" style={{ alignSelf: 'flex-start', paddingLeft: 4 }} onClick={onBack}>
        <ArrowLeft aria-hidden /> All projects
      </button>
      <div className="page-head">
        <input
          className="project-name"
          value={name}
          aria-label="Project name"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== project.name && void run(async () => onChange(await window.amber.projects.update(project.id, { name })))}
        />
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            newConversation(project.id)
            setTarget('amber')
            setScreen('chat')
          }}
        >
          <Plus aria-hidden /> New chat in this project
        </button>
      </div>
      {error && <Notice kind="error">{error}</Notice>}

      <Card title="Instructions" hint="Amber follows these in every chat of this project, for example who it's for, the tone, or facts to keep in mind.">
        <textarea
          className="textarea"
          value={instructions}
          placeholder="e.g. This is my garden planner. I live in Delhi and grow vegetables on a balcony. Keep answers practical."
          aria-label="Project instructions"
          onChange={(e) => setInstructions(e.target.value)}
          onBlur={() => instructions !== project.instructions && void run(async () => onChange(await window.amber.projects.update(project.id, { instructions })))}
        />
      </Card>

      <Card
        title="Documents"
        hint="Every chat in this project can answer from these, with the page or slide it used."
        actions={
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            <Upload aria-hidden /> Add documents
          </button>
        }
      >
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept={ACCEPTED_EXTENSIONS}
          aria-label="Choose project documents"
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files)
            e.target.value = ''
          }}
        />
        {reading && <p className="muted small">Reading {reading}…</p>}
        {project.documents.length === 0 ? (
          <p className="muted small">No documents yet. Word, PowerPoint, Excel, PDF, text and code files all work.</p>
        ) : (
          <div className="list">
            {project.documents.map((d) => (
              <div key={d.id} className="list-item">
                <FileText size={16} aria-hidden />
                <div className="grow">
                  <div className="title">{d.name}</div>
                  <div className="muted small">{describeDocument(d.kind, d.unitCount)}</div>
                </div>
                <button
                  type="button"
                  className="btn ghost icon danger"
                  aria-label={`Remove ${d.name}`}
                  onClick={() => void run(async () => onChange(await window.amber.projects.removeDocument(project.id, d.id)))}
                >
                  <Trash aria-hidden />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Chats">
        {chats.length === 0 ? (
          <p className="muted small">No chats yet.</p>
        ) : (
          <div className="list">
            {chats.map((c) => (
              <div key={c.id} className="list-item clickable" onClick={() => void openConversation(c.id)}>
                <MessageSquare size={16} aria-hidden />
                <div className="grow">
                  <div className="title">{c.title}</div>
                  <div className="muted small">Last {formatWhen(c.updatedAt)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div>
        <button
          type="button"
          className="btn danger"
          onClick={() => {
            if (window.confirm(`Delete the project “${project.name}”? Its documents are removed; its chats are kept in Chats.`)) {
              void run(async () => {
                await window.amber.projects.remove(project.id)
                onChange(null)
              })
            }
          }}
        >
          Delete project
        </button>
      </div>
    </div>
  )
}

export function ProjectsScreen() {
  const [projects, setProjects] = useState<Project[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = async (): Promise<void> => setProjects(await window.amber.projects.list())
  useEffect(() => {
    void load()
  }, [])

  const open = projects.find((p) => p.id === openId)
  if (open) {
    return (
      <ProjectDetail
        project={open}
        onBack={() => setOpenId(null)}
        onChange={(p) => {
          if (!p) setOpenId(null)
          void load()
        }}
      />
    )
  }

  const create = async (): Promise<void> => {
    setError(null)
    try {
      const p = await window.amber.projects.create(newName)
      setCreating(false)
      setNewName('')
      await load()
      setOpenId(p.id)
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <div className="page">
      <PageHead
        title="Projects"
        hint="Keep related chats together, with instructions and documents they all share."
        actions={
          <button type="button" className="btn primary" onClick={() => setCreating(true)}>
            <Plus aria-hidden /> New project
          </button>
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      {creating && (
        <div className="row">
          <input
            className="input grow"
            autoFocus
            value={newName}
            placeholder="Project name, e.g. Garden planner"
            aria-label="New project name"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newName.trim()) void create()
              if (e.key === 'Escape') setCreating(false)
            }}
          />
          <button type="button" className="btn primary" disabled={!newName.trim()} onClick={() => void create()}>
            Create
          </button>
          <button type="button" className="btn ghost" onClick={() => setCreating(false)}>
            Cancel
          </button>
        </div>
      )}
      {projects.length === 0 && !creating ? (
        <div className="empty">
          <FolderKanban size={32} aria-hidden />
          <p>No projects yet. A project is useful for anything you come back to, like a course, a trip or a work task.</p>
        </div>
      ) : (
        <div className="grid-2">
          {projects.map((p) => (
            <button key={p.id} type="button" className="preset" onClick={() => setOpenId(p.id)}>
              <h3>{p.name}</h3>
              <p className="muted small">
                {p.conversationCount} {p.conversationCount === 1 ? 'chat' : 'chats'}, {p.documents.length} {p.documents.length === 1 ? 'document' : 'documents'}
              </p>
              {p.instructions && <p className="muted small project-brief">{p.instructions}</p>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
