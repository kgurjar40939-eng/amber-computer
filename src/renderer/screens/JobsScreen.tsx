import { CalendarClock, Mic, Paperclip, Play, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { JobSummary, JobView } from '@shared/jobs'
import { JobDetail, STATUS_LABEL, statusClass } from '../components/JobDetail'
import { MemoryPanel, SpecialistsPanel } from '../components/JobPanels'
import { Card, errorText, PageHead } from '../components/ui'
import { onAmberEvent } from '../store'
import { startDictation, stopVoiceChat, useVoice } from '../voice'

// The home screen: give Amber a job in plain English (typed or spoken), follow its plan and every
// step it takes, approve what cannot be undone, and move the project's simulated clock forward.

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
]

export function JobsScreen() {
  const [goal, setGoal] = useState('')
  const [attachments, setAttachments] = useState<string[]>([])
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

  const start = async (): Promise<void> => {
    setError(null)
    try {
      if (dictating) await stopVoiceChat()
      const created = await window.amber.jobs.start(goal, attachments)
      setGoal('')
      setAttachments([])
      setSelected(created.id)
    } catch (e) {
      setError(errorText(e))
    }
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
    if (path) setAttachments((list) => [...list, path])
  }

  const toggleDictation = (): void => {
    if (dictating) return void stopVoiceChat()
    void startDictation((said) => setGoal((prev) => (prev.trim() ? `${prev.trimEnd()} ${said}` : said))).catch((e) => setError(errorText(e)))
  }

  return (
    <div className="page wide">
      <PageHead
        title="Jobs"
        hint="Hand Amber a job the way you would hand it to a colleague. It plans, uses the project's files, mail and schedule, asks before anything that cannot be undone, and logs every step."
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

      <Card>
        <textarea
          className="textarea"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder={dictating ? 'Listening… speak, then pause' : 'Give Amber a job, e.g. "Which purchase orders will arrive after the schedule needs them?"'}
          aria-label="Job"
        />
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
            <button type="button" className="btn primary" disabled={!goal.trim()} onClick={() => void start()}>
              <Play aria-hidden /> Start
            </button>
          </div>
        </div>
      </Card>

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
