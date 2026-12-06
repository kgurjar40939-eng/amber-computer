import { Code, Pencil, Plus, Trash } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CodingAgent, SavedPrompt } from '@shared/types'
import { Card, errorText, Notice, PageHead } from '../components/ui'
import { useStore } from '../store'

/** The prompt being added (id null) or edited. */
interface Draft {
  id: string | null
  title: string
  text: string
}

function SavedPrompts() {
  const [prompts, setPrompts] = useState<SavedPrompt[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = async (): Promise<void> => setPrompts(await window.amber.prompts.list())
  useEffect(() => {
    void load()
  }, [])

  const save = async (): Promise<void> => {
    if (!draft) return
    try {
      if (draft.id) await window.amber.prompts.update(draft.id, { title: draft.title, text: draft.text })
      else await window.amber.prompts.add(draft.title, draft.text)
      setDraft(null)
      setError(null)
      await load()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const remove = async (p: SavedPrompt): Promise<void> => {
    if (!window.confirm(`Delete the saved prompt “${p.title}”?`)) return
    await window.amber.prompts.remove(p.id)
    if (draft?.id === p.id) setDraft(null)
    await load()
  }

  const form = draft && (
    <div className="stack" aria-label={draft.id ? 'Edit prompt' : 'New prompt'}>
      <label className="field">
        <span>Name</span>
        <input className="input" value={draft.title} maxLength={80} autoFocus onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      </label>
      <label className="field">
        <span>Prompt</span>
        <textarea className="textarea" value={draft.text} maxLength={4000} onChange={(e) => setDraft({ ...draft, text: e.target.value })} placeholder="For example: Explain {topic} with three examples." />
      </label>
      <div className="row">
        <button type="button" className="btn primary" onClick={() => void save()} disabled={!draft.title.trim() || !draft.text.trim()}>
          Save
        </button>
        <button type="button" className="btn ghost" onClick={() => setDraft(null)}>
          Cancel
        </button>
      </div>
    </div>
  )

  return (
    <Card
      title="Saved prompts"
      hint="Type / at the start of the message box to use one, in a chat or the quick chat. Words in {curly brackets} are blanks: Amber selects the first one so you can type over it."
      actions={
        <button type="button" className="btn" onClick={() => setDraft({ id: null, title: '', text: '' })}>
          <Plus aria-hidden /> Add a prompt
        </button>
      }
    >
      {draft && !draft.id && form}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="list">
        {prompts.length === 0 && <div className="empty">No saved prompts. Add one above.</div>}
        {prompts.map((p) =>
          draft?.id === p.id ? (
            <div key={p.id} className="list-item">
              <div className="grow">{form}</div>
            </div>
          ) : (
            <div key={p.id} className="list-item">
              <div className="grow">
                <div className="title">{p.title}</div>
                <div className="muted small prompt-text">{p.text}</div>
              </div>
              <button type="button" className="btn ghost icon" aria-label={`Edit ${p.title}`} title="Edit" onClick={() => setDraft({ id: p.id, title: p.title, text: p.text })}>
                <Pencil aria-hidden />
              </button>
              <button type="button" className="btn ghost icon danger" aria-label={`Delete ${p.title}`} title="Delete" onClick={() => void remove(p)}>
                <Trash aria-hidden />
              </button>
            </div>
          ),
        )}
      </div>
    </Card>
  )
}

function CodingAgents() {
  const grants = useStore((s) => s.settings.files.grants)
  const [agents, setAgents] = useState<CodingAgent[] | null>(null)
  const [folder, setFolder] = useState(grants[0] ?? '')
  const [prompt, setPrompt] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    void window.amber.agents.codingAgents().then(setAgents)
  }, [])
  useEffect(() => {
    if (!grants.includes(folder)) setFolder(grants[0] ?? '')
  }, [grants, folder])

  const open = async (agent: CodingAgent): Promise<void> => {
    setMessage(null)
    try {
      await window.amber.agents.handOff(agent.id, folder, prompt)
      setMessage({ ok: true, text: `${agent.name} opened in a new terminal. Your prompt is on the clipboard: paste it with Ctrl+V.` })
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
    }
  }

  return (
    <Card title="Coding agents" hint="Amber opens the agent in a terminal in your project folder and copies your request, so you only have to paste it.">
      <div className="row">
        <label className="field grow">
          <span>Project folder</span>
          <select className="select" value={folder} onChange={(e) => setFolder(e.target.value)} disabled={!grants.length}>
            {grants.length === 0 && <option value="">Choose a folder on the Files page first</option>}
            {grants.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
      </div>
      <textarea className="textarea" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="What should the agent do?" aria-label="Prompt for the coding agent" />
      <div className="list">
        {(agents ?? []).map((a) => (
          <div key={a.id} className="list-item">
            <Code size={16} aria-hidden />
            <div className="grow">
              <div className="title">{a.name}</div>
              <div className="muted small">{a.installed ? `Installed. ${a.note}` : `Not installed. ${a.note}`}</div>
            </div>
            <button type="button" className="btn" disabled={!a.installed || !folder || !prompt.trim()} onClick={() => void open(a)}>
              Open
            </button>
          </div>
        ))}
        {agents === null && <p className="muted small">Looking for installed agents…</p>}
      </div>
      {message && <Notice kind={message.ok ? 'ok' : 'error'}>{message.text}</Notice>}
    </Card>
  )
}

export function AgentsScreen() {
  const presets = useStore((s) => s.presets)
  const settings = useStore((s) => s.settings)
  const updateSettings = useStore((s) => s.updateSettings)
  const setScreen = useStore((s) => s.setScreen)
  const setTarget = useStore((s) => s.setTarget)

  return (
    <div className="page">
      <PageHead title="Agents" hint="Choose how Amber answers, keep prompts you use often, or hand a coding task to a coding agent." />
      <section className="card">
        <div className="card-head">
          <div>
            <h2>Answer style</h2>
            <p className="small">You can also change this from the + button in the message box. Voice chat always uses short spoken answers.</p>
          </div>
        </div>
        <div className="grid-2">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`preset${settings.ai.preset === p.id ? ' active' : ''}`}
              aria-pressed={settings.ai.preset === p.id}
              onClick={() => void updateSettings({ ai: { preset: p.id } })}
            >
              <h3>{p.name}</h3>
              <p className="muted small">{p.description}</p>
            </button>
          ))}
        </div>
      </section>
      <SavedPrompts />
      <Card title="Tools and tasks" hint="For browsing, running tools, skills and scheduled jobs, use the Hermes agent.">
        <div className="row">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setTarget('hermes')
              setScreen('hermes')
            }}
          >
            Open Hermes
          </button>
        </div>
      </Card>
      <CodingAgents />
    </div>
  )
}
