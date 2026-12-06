import { CalendarClock, ListChecks, Mic, Paperclip, Play, SlidersHorizontal, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { DEFAULT_JOB_OPTIONS, type JobOptions, type JobSummary, type JobView } from '@shared/jobs'
import { JobDetail, STATUS_LABEL, statusClass } from '../components/JobDetail'
import { MemoryPanel, SpecialistsPanel } from '../components/JobPanels'
import { Card, errorText, PageHead } from '../components/ui'
import { onAmberEvent, useStore } from '../store'
import { startDictation, stopVoiceChat, useVoice } from '../voice'

// The Command Center (home): tell Amber what needs doing in plain English (typed or spoken), attach
// files, choose to plan first or start, follow every step, approve what cannot be undone, and move
// the project's simulated clock forward.

const DRAFT_KEY = 'amber.commandDraft'
const ACCEPTED = 'PDF, Word, Excel, PowerPoint, CSV, text, Markdown, JSON and photos (PNG, JPG, WebP), up to 50 MB each'

const EXAMPLES: { label: string; goal: string; attach?: string }[] = [
  {
    label: 'Chase late submittals',
    goal: 'Chase every submittal more than a week late, update the log as vendors reply, and tell me which ones put the schedule at risk.',
  },
  { label: 'Check the switchgear submittal', goal: "Check whether the switchgear submittal from the vendor meets our spec and tell me what's missing." },
  {
    label: 'Check a delivery note photo',
    goal: "Here's a photo of today's delivery note. Check it against the PO and tell me what to do.",
    attach: 'photos/DN-7781 delivery note PO-4506.png',
  },
  { label: 'POs late for the schedule', goal: 'Which purchase orders will arrive after the schedule needs them, and what should we do about each?' },
]

export function JobsScreen() {
  // The draft survives switching screens and restarting the app.
  const [goal, setGoal] = useState(() => localStorage.getItem(DRAFT_KEY) ?? '')
  const [attachments, setAttachments] = useState<string[]>([])
  const [options, setOptions] = useState<JobOptions>(DEFAULT_JOB_OPTIONS)
  const [showOptions, setShowOptions] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const focusJobId = useStore((s) => s.focusJobId)
  const [jobs, setJobs] = useState<JobSummary[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [job, setJob] = useState<JobView | null>(null)
  const [today, setToday] = useState<{ today: string; day: number } | null>(null)
  const [dayNote, setDayNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const voice = useVoice()
  const dictating = voice.active && voice.mode === 'dictate'
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(async () => {
    try {
      const [list, clock] = await Promise.all([window.amber.jobs.list(), window.amber.jobs.today()])
      setJobs(list)
      setToday(clock)
      const id = selected ?? list[0]?.id ?? null
      if (id !== selected) setSelected(id)
      setJob(id ? await window.amber.jobs.get(id) : null)
    } catch (e) {
      setError(errorText(e))
    }
  }, [selected])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Live updates: every saved step sends jobs:update; refresh at most a few times a second.
  useEffect(
    () =>
      onAmberEvent((event) => {
        if (event.type !== 'jobs:update' || timer.current) return
        timer.current = setTimeout(() => {
          timer.current = null
          void refresh()
        }, 300)
      }),
    [refresh],
  )

  useEffect(() => {
    localStorage.setItem(DRAFT_KEY, goal)
  }, [goal])

  // Opened from Overview, Approvals or Audit: show that job.
  useEffect(() => {
    if (!focusJobId) return
    setSelected(focusJobId)
    useStore.setState({ focusJobId: null })
  }, [focusJobId])

  /** Plan first: Amber plans with read-only tools and waits for your approval before changing anything. */
  const start = async (mode: JobOptions['mode']): Promise<void> => {
    setError(null)
    if (!goal.trim()) return setError('Write what Amber should do first.')
    try {
      if (dictating) await stopVoiceChat()
      const created = await window.amber.jobs.start(goal, attachments, { ...options, mode })
      setGoal('')
      setAttachments([])
      setSelected(created.id)
    } catch (e) {
      setError(errorText(e))
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      void start('run')
    }
  }

  /** Adds files after checking them in the main process (type, size, protected folders, duplicates). */
  const addFiles = async (paths: string[]): Promise<void> => {
    const problems: string[] = []
    for (const path of paths) {
      if (!path) continue
      if (attachments.includes(path)) {
        problems.push(`${path.split(/[\\/]/).pop()} is already attached`)
        continue
      }
      const problem = await window.amber.jobs.checkFile(path)
      if (problem) problems.push(problem)
      else setAttachments((list) => (list.includes(path) ? list : [...list, path]))
    }
    setError(problems.length ? problems.join(' · ') : null)
  }

  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault()
    setDragOver(false)
    void addFiles(Array.from(e.dataTransfer.files).map((file) => window.amber.files.pathOf(file)))
  }

  const nextDay = async (): Promise<void> => {
    setError(null)
    try {
      const day = await window.amber.jobs.nextDay()
      setDayNote(`Day ${day.day} (${day.today}): ${day.events.length ? day.events.join(' · ') : 'nothing new'}${day.woken.length ? ` · woke ${day.woken.length} job(s)` : ''}`)
      void refresh()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const attach = async (): Promise<void> => {
    const path = await window.amber.jobs.pickFile()
    if (path) await addFiles([path])
  }

  const toggleDictation = (): void => {
    if (dictating) return void stopVoiceChat()
    void startDictation((said) => setGoal((prev) => (prev.trim() ? `${prev.trimEnd()} ${said}` : said))).catch((e) => setError(errorText(e)))
  }

  return (
    <div className="page wide">
      <PageHead
        title="Command Center"
        hint="Tell Amber what needs to be done, the way you would tell a colleague. It plans, uses the project's files, mail and schedule, asks before anything that cannot be undone, and logs every step."
        actions={
          <>
            <span className="jobs-date">
              <CalendarClock size={16} aria-hidden /> {today ? `Day ${today.day} · ${today.today}` : '…'}
            </span>
            <button type="button" className="btn" onClick={() => void nextDay()} title="Move the simulated project clock forward one day">
              Next day
            </button>
          </>
        }
      />
      {dayNote && <div className="notice">{dayNote}</div>}
      {voice.error && <div className="notice warn">{voice.error}</div>}
      {error && <div className="notice error">{error}</div>}

      <div
        className={`drop-zone${dragOver ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
      <Card>
        <textarea
          className="textarea"
          style={{ minHeight: 110 }}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={dictating ? 'Listening… speak, then pause' : 'What needs to be done? e.g. "Which purchase orders will arrive after the schedule needs them, and what should we do about each?"'}
          aria-label="What Amber should do"
        />
        <span className="muted small">
          {dragOver ? `Drop to attach: ${ACCEPTED}.` : `Drag files here or use the paperclip: ${ACCEPTED}. Files from elsewhere are copied into the project (photos/ or uploads/). Ctrl+Enter starts.`}
        </span>
        {showOptions && (
          <div className="job-options">
            <label>
              Priority
              <select className="select" value={options.priority} onChange={(e) => setOptions({ ...options, priority: e.target.value as JobOptions['priority'] })}>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </label>
            <label>
              Deadline (project calendar)
              <input className="input" type="date" value={options.deadline ?? ''} onChange={(e) => setOptions({ ...options, deadline: e.target.value || null })} />
            </label>
            <label>
              Report
              <select className="select" value={options.output} onChange={(e) => setOptions({ ...options, output: e.target.value as JobOptions['output'] })}>
                <option value="summary">Short summary</option>
                <option value="report">Full report</option>
                <option value="table">Table, one item per row</option>
              </select>
            </label>
            <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={options.approveRecordChanges} onChange={(e) => setOptions({ ...options, approveRecordChanges: e.target.checked })} />
              Also ask me before changing records
            </label>
          </div>
        )}
        {attachments.length > 0 && (
          <div className="row">
            {attachments.map((a) => (
              <span key={a} className="tag">
                {a.split(/[\\/]/).pop()}
                <button type="button" className="btn ghost icon chip-x" aria-label={`Remove ${a}`} onClick={() => setAttachments((list) => list.filter((x) => x !== a))}>
                  <X aria-hidden />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="row spread">
          <div className="row">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                className="btn ghost"
                onClick={() => {
                  setGoal(ex.goal)
                  setAttachments(ex.attach ? [ex.attach] : [])
                }}
              >
                {ex.label}
              </button>
            ))}
          </div>
          <div className="row">
            <button type="button" className="btn ghost icon" onClick={() => void attach()} title="Attach a site photo or document" aria-label="Attach a site photo or document">
              <Paperclip aria-hidden />
            </button>
            <button
              type="button"
              className={`btn ghost icon mic-btn${dictating ? ' live' : ''}`}
              disabled={voice.starting}
              onClick={toggleDictation}
              title={dictating ? 'Stop dictation' : 'Dictate the job (voice files download in Settings › Voice)'}
              aria-label={dictating ? 'Stop dictation' : 'Dictate'}
            >
              <Mic aria-hidden />
            </button>
            <button type="button" className="btn ghost icon" onClick={() => setShowOptions(!showOptions)} title="Priority, deadline, report and approval options" aria-label="Options" aria-pressed={showOptions}>
              <SlidersHorizontal aria-hidden />
            </button>
            <button type="button" className="btn" disabled={!goal.trim()} onClick={() => void start('plan')} title="Amber plans using read-only tools and waits for you to approve the plan before it changes anything">
              <ListChecks aria-hidden /> Plan first
            </button>
            <button type="button" className="btn primary" disabled={!goal.trim()} onClick={() => void start('run')} title="Start now (Ctrl+Enter). Emails and orders still wait for your approval">
              <Play aria-hidden /> Start
            </button>
          </div>
        </div>
      </Card>
      </div>

      <div className="jobs-layout">
        <nav className="job-list" aria-label="Jobs">
          {jobs.length === 0 && <p className="muted small">No jobs yet.</p>}
          {jobs.map((j) => (
            <button key={j.id} type="button" className={`job-item${j.id === selected ? ' active' : ''}`} onClick={() => setSelected(j.id)}>
              <span className="goal">{j.goal}</span>
              <span className={`tag ${statusClass(j.status)}`}>{STATUS_LABEL[j.status]}</span>
            </button>
          ))}
        </nav>
        <div>{job ? <JobDetail job={job} onChanged={() => void refresh()} /> : <p className="muted">Start a job, or pick one on the left.</p>}</div>
      </div>

      <div className="grid-2">
        <SpecialistsPanel />
        <MemoryPanel />
      </div>
    </div>
  )
}
