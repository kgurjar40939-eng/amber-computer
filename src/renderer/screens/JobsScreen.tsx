import { CalendarClock, Database, Download, FileJson, ListChecks, Mic, Paperclip, Play, RotateCcw, Search, SlidersHorizontal, Sparkles, SquarePen, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { DEFAULT_JOB_OPTIONS, type JobOptions, type JobSummary, type JobView } from '@shared/jobs'
import { JobDetail, STATUS_LABEL, statusClass } from '../components/JobDetail'
import { MemoryPanel, SpecialistsPanel } from '../components/JobPanels'
import { errorText } from '../components/ui'
import { onAmberEvent, useStore } from '../store'
import { startDictation, stopVoiceChat, useVoice } from '../voice'

// The Command Center (home), laid out like a chat: jobs on the left, the selected job as a
// conversation in the middle (your request, then Amber's plan, approvals, report and log), and the
// message box at the bottom. Type a job and press Enter; attach files; plan first or start; answer
// Amber's questions from the same box; export or delete a job; move the simulated clock forward.

const DRAFT_KEY = 'amber.commandDraft'
const NEW = 'new'
const ACCEPTED = 'PDF, Word, Excel, PowerPoint, CSV, text, Markdown, JSON and photos (PNG, JPG, WebP), up to 50 MB each'

/** Example jobs on the sample project ("Project Alpha"); see docs/TRY-IT.md for what each shows. */
const EXAMPLES: { label: string; about: string; goal: string; attach?: string }[] = [
  {
    label: 'Chase late submittals',
    about: 'Several days: emails wait for your approval, vendors reply, the log is updated',
    goal: 'Chase every submittal more than a week late, update the log as vendors reply, and tell me which ones put the schedule at risk.',
  },
  {
    label: 'Check the switchgear submittal',
    about: 'Word spec vs vendor PDF, clause by clause; catches a contradicting email',
    goal: "Check whether the switchgear submittal from the vendor meets our spec and tell me what's missing.",
  },
  {
    label: 'Check a delivery note photo',
    about: 'Reads a site photo and compares it with the purchase order',
    goal: "Here's a photo of today's delivery note. Check it against the PO and tell me what to do.",
    attach: 'photos/DN-7781 delivery note PO-4506.png',
  },
  {
    label: 'POs late for the schedule',
    about: 'A job Amber was never built for: POs vs schedule vs past lead times',
    goal: 'Which purchase orders will arrive after the schedule needs them, and what should we do about each?',
  },
  {
    label: 'Everything on GEN-01',
    about: 'Matches one item across the PO, submittal log, schedule and emails',
    goal: 'Find everything we have on the generator GEN-01: purchase order, submittal, schedule activity and emails.',
  },
  {
    label: 'What the chiller spec requires',
    about: 'Reads the PDF spec and lists each requirement with its clause',
    goal: 'What must the chiller vendor submit under spec section 23 64 16? List each requirement with its clause.',
  },
  {
    label: 'Transformer lead time',
    about: 'Past deliveries give a range; the schedule gives the date needed',
    goal: 'How long do transformers usually take to arrive, and by when must TX-01 be delivered to keep the schedule?',
  },
  {
    label: 'What vendors have said',
    about: 'Reads the project mailbox and lists what still needs an answer',
    goal: 'Read the inbox and tell me what each vendor has said and what still needs an answer from us.',
  },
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
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<string>(NEW)
  const [job, setJob] = useState<JobView | null>(null)
  const [today, setToday] = useState<{ today: string; day: number } | null>(null)
  const [dayNote, setDayNote] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const voice = useVoice()
  const dictating = voice.active && voice.mode === 'dictate'
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scroller = useRef<HTMLDivElement | null>(null)
  const box = useRef<HTMLTextAreaElement | null>(null)

  const refresh = useCallback(async () => {
    try {
      const [list, clock] = await Promise.all([window.amber.jobs.list(), window.amber.jobs.today()])
      setJobs(list)
      setToday(clock)
      if (selected === NEW) return setJob(null)
      const view = await window.amber.jobs.get(selected)
      if (!view) {
        setSelected(NEW)
        return setJob(null)
      }
      setJob(view)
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
        }, 250)
      }),
    [refresh],
  )

  useEffect(() => {
    localStorage.setItem(DRAFT_KEY, goal)
    // The message box grows with the text, like a chat.
    const el = box.current
    if (el) {
      el.style.height = 'auto'
      el.style.height = `${Math.min(el.scrollHeight, 220)}px`
    }
  }, [goal])

  // Opened from Overview, Approvals or Audit: show that job.
  useEffect(() => {
    if (!focusJobId) return
    open(focusJobId)
    useStore.setState({ focusJobId: null })
  }, [focusJobId])

  const open = (id: string): void => {
    if (id === selected) return
    setJob(null)
    setInfo(null)
    setSelected(id)
    scroller.current?.scrollTo(0, 0)
  }

  const newJob = (): void => {
    open(NEW)
    box.current?.focus()
  }

  const replying = Boolean(job && job.status === 'waiting_human' && job.options.mode !== 'plan')

  /** Plan first: Amber plans with read-only tools and waits for your approval before changing anything. */
  const start = async (mode: JobOptions['mode']): Promise<void> => {
    setError(null)
    if (!goal.trim()) return setError('Write what Amber should do first.')
    try {
      if (dictating) await stopVoiceChat()
      const created = await window.amber.jobs.start(goal, attachments, { ...options, mode })
      setGoal('')
      setAttachments([])
      open(created.id)
    } catch (e) {
      setError(errorText(e))
    }
  }

  /** The job asked a question: the message box answers it. */
  const reply = async (): Promise<void> => {
    if (!job || !goal.trim()) return
    setError(null)
    try {
      if (dictating) await stopVoiceChat()
      await window.amber.jobs.answer(job.id, goal.trim())
      setGoal('')
      void refresh()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const send = (): void => void (replying ? reply() : start('run'))

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    // Enter sends, Shift+Enter starts a new line (Ctrl+Enter also sends).
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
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

  const remove = async (target: JobSummary | JobView): Promise<void> => {
    const ok = window.confirm(`Delete this job?\n\n"${target.goal.slice(0, 140)}"\n\nIts plan, steps and approvals are removed. Emails already in the outbox stay, and the audit log keeps a record. This cannot be undone.`)
    if (!ok) return
    setError(null)
    try {
      await window.amber.jobs.remove(target.id)
      if (target.id === selected) open(NEW)
      setInfo('Job deleted.')
      void refresh()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const exportJob = async (format: 'md' | 'json'): Promise<void> => {
    if (!job) return
    setError(null)
    try {
      const path = await window.amber.jobs.exportJob(job.id, format)
      if (path) setInfo(`Saved to ${path}`)
    } catch (e) {
      setError(errorText(e))
    }
  }

  const resetSample = async (): Promise<void> => {
    setError(null)
    try {
      if (await window.amber.jobs.resetSample()) {
        open(NEW)
        setDayNote(null)
        setInfo('The sample project is back at day 1 and all jobs were deleted.')
        setTimeout(() => void refresh(), 300)
      }
    } catch (e) {
      setError(errorText(e))
    }
  }

  const loadDemo = async (): Promise<void> => {
    setError(null)
    try {
      if (await window.amber.jobs.loadDemo()) {
        open(NEW)
        setDayNote(null)
        setInfo('Demo data loaded: the four demo jobs from a real run, finished over five simulated days, with the emails sent, memory and the audit log. Pick a job on the left.')
        setTimeout(() => void refresh(), 300)
      }
    } catch (e) {
      setError(errorText(e))
    }
  }

  const shown = filter.trim() ? jobs.filter((j) => j.goal.toLowerCase().includes(filter.trim().toLowerCase())) : jobs

  return (
    <div className="chat-shell">
      <aside className="chat-side" aria-label="Jobs">
        <button type="button" className="btn primary chat-new" onClick={newJob}>
          <SquarePen aria-hidden /> New job
        </button>
        <label className="chat-search">
          <Search aria-hidden />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search jobs" aria-label="Search jobs" />
        </label>
        <nav className="job-list">
          {jobs.length === 0 && <p className="muted small">No jobs yet. Pick an example or type one.</p>}
          {jobs.length > 0 && shown.length === 0 && <p className="muted small">No job matches.</p>}
          {shown.map((j) => (
            <div key={j.id} className={`job-item${j.id === selected ? ' active' : ''}`}>
              <button type="button" className="job-open" onClick={() => open(j.id)} title={j.goal}>
                <span className="goal">{j.goal}</span>
                <span className={`tag ${statusClass(j.status)}`}>{STATUS_LABEL[j.status]}</span>
              </button>
              <button type="button" className="btn ghost icon job-del" onClick={() => void remove(j)} title="Delete this job" aria-label={`Delete job: ${j.goal.slice(0, 60)}`}>
                <Trash2 aria-hidden />
              </button>
            </div>
          ))}
        </nav>
        <div className="chat-side-foot">
          <div className="row spread">
            <span className="jobs-date" title="The sample project's simulated calendar">
              <CalendarClock size={16} aria-hidden /> {today ? `Day ${today.day} · ${today.today}` : '…'}
            </span>
            <button type="button" className="btn" onClick={() => void nextDay()} title="Move the simulated project clock forward one day: vendors reply and waiting jobs wake up">
              Next day
            </button>
          </div>
          <div className="row">
            <button type="button" className="btn ghost small-btn" onClick={() => void window.amber.jobs.openProject().catch((e) => setError(errorText(e)))} title="Open the test dataset (CSV tables, specs, photo, emails) in File Explorer">
              <Database aria-hidden /> Sample data
            </button>
            <button type="button" className="btn ghost small-btn" onClick={() => void loadDemo()} title="Fill every screen with a recorded real run: four finished jobs, the emails sent, memory and the audit log">
              <Sparkles aria-hidden /> Load demo data
            </button>
          </div>
          <button type="button" className="btn ghost small-btn" onClick={() => void resetSample()} title="Delete every job and put the sample project back to day 1">
            <RotateCcw aria-hidden /> Reset sample data
          </button>
        </div>
      </aside>

      <section className="chat-main">
        {job && (
          <header className="chat-head">
            <div className="row" style={{ minWidth: 0 }}>
              <span className={`tag ${statusClass(job.status)}`}>{STATUS_LABEL[job.status]}</span>
              <span className="muted small nowrap">
                {job.id} · {job.options.mode === 'plan' ? 'plan first' : 'run'} · {job.options.priority} priority
                {job.options.deadline ? ` · due ${job.options.deadline}` : ''}
                {job.options.approveRecordChanges ? ' · record changes need approval' : ''}
              </span>
            </div>
            <div className="row">
              <button type="button" className="btn ghost" onClick={() => void exportJob('md')} title="Save the report, sources and action log as a Markdown file">
                <Download aria-hidden /> Export report
              </button>
              <button type="button" className="btn ghost" onClick={() => void exportJob('json')} title="Save everything about this job as JSON">
                <FileJson aria-hidden /> JSON
              </button>
              <button type="button" className="btn ghost danger-text" onClick={() => void remove(job)} title="Delete this job">
                <Trash2 aria-hidden /> Delete
              </button>
            </div>
          </header>
        )}

        <div className="chat-scroll screen-scroll" ref={scroller}>
          <div className="chat-thread">
            {dayNote && <div className="notice">{dayNote}</div>}
            {info && <div className="notice ok">{info}</div>}
            {voice.error && <div className="notice warn">{voice.error}</div>}
            {error && <div className="notice error">{error}</div>}

            {selected === NEW ? (
              <div className="chat-welcome">
                <h1>What should Amber do?</h1>
                <p className="muted">
                  Give it a job in plain English, the way you would ask a colleague. It plans, works through the project's records, documents, photos and mailbox, asks you before
                  anything that cannot be undone, and shows the source of every answer. The examples run on the sample project, Project Alpha.
                </p>
                <div className="chat-examples">
                  {EXAMPLES.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      className="chat-example"
                      onClick={() => {
                        setGoal(ex.goal)
                        setAttachments(ex.attach ? [ex.attach] : [])
                        box.current?.focus()
                      }}
                    >
                      <strong>{ex.label}</strong>
                      <span>{ex.about}</span>
                    </button>
                  ))}
                </div>
                <details className="chat-more">
                  <summary>Specialists and project memory</summary>
                  <div className="grid-2">
                    <SpecialistsPanel />
                    <MemoryPanel />
                  </div>
                </details>
              </div>
            ) : !job ? (
              <p className="muted">Loading…</p>
            ) : (
              <>
                <div className="msg user">
                  <div className="bubble">{job.goal}</div>
                </div>
                <div className="msg amber">
                  <div className="avatar" aria-hidden>
                    A
                  </div>
                  <div className="msg-body">
                    <JobDetail job={job} onChanged={() => void refresh()} />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div
          className={`chat-composer drop-zone${dragOver ? ' over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          <div className="composer-box">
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
            <textarea
              ref={box}
              className="composer-input"
              rows={1}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={
                dictating
                  ? 'Listening… speak, then pause'
                  : replying
                    ? `Answer Amber: ${job?.waiting?.question ?? ''}`
                    : job
                      ? 'Give Amber a new job…'
                      : 'Give Amber a job, e.g. "Which purchase orders will arrive after the schedule needs them?"'
              }
              aria-label={replying ? 'Your answer to Amber' : 'What Amber should do'}
            />
            {showOptions && !replying && (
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
            <div className="row spread">
              <div className="row">
                <button type="button" className="btn ghost icon" onClick={() => void attach()} title="Attach a site photo or document" aria-label="Attach a site photo or document">
                  <Paperclip aria-hidden />
                </button>
                <button
                  type="button"
                  className={`btn ghost icon mic-btn${dictating ? ' live' : ''}`}
                  disabled={voice.starting}
                  onClick={toggleDictation}
                  title={dictating ? 'Stop dictation' : 'Dictate (voice files download in Settings › Voice)'}
                  aria-label={dictating ? 'Stop dictation' : 'Dictate'}
                >
                  <Mic aria-hidden />
                </button>
                {!replying && (
                  <button type="button" className="btn ghost icon" onClick={() => setShowOptions(!showOptions)} title="Priority, deadline, report and approval options" aria-label="Options" aria-pressed={showOptions}>
                    <SlidersHorizontal aria-hidden />
                  </button>
                )}
              </div>
              <div className="row">
                {!replying && (
                  <button type="button" className="btn" disabled={!goal.trim()} onClick={() => void start('plan')} title="Amber plans using read-only tools and waits for you to approve the plan before it changes anything">
                    <ListChecks aria-hidden /> Plan first
                  </button>
                )}
                <button type="button" className="btn primary" disabled={!goal.trim()} onClick={send} title={replying ? 'Send your answer (Enter)' : 'Start now (Enter). Emails and orders still wait for your approval'}>
                  <Play aria-hidden /> {replying ? 'Answer' : 'Start'}
                </button>
              </div>
            </div>
          </div>
          <p className="chat-foot-note">{dragOver ? `Drop to attach: ${ACCEPTED}.` : 'Enter to send, Shift+Enter for a new line. Drag files here to attach them. Emails and orders always wait for your approval.'}</p>
        </div>
      </section>
    </div>
  )
}
