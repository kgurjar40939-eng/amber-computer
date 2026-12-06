import { addDays } from './context'
import type { AgentDb } from './db'
import type { Email, Project } from './project'
import { jobRecap } from './recap'
import type { DayResult } from '../shared/jobs'

// Simulated days. advanceDay() moves clock.json forward one day, applies that day's events file
// (new inbox messages, changed dates, a one-time tool failure) and wakes the jobs that were waiting.

type DayEvent =
  | { type: 'inbox'; message: Omit<Email, 'file'> }
  | { type: 'update_csv'; file: string; match: Record<string, string>; set: Record<string, string> }
  | { type: 'fail_once'; tool: string; error: string }

function applyEvent(project: Project, event: DayEvent): string {
  switch (event.type) {
    case 'inbox': {
      const m = event.message
      project.writeJson(`inbox/${m.date}_${m.id}.json`, m)
      return `New email from ${m.from}: "${m.subject}"`
    }
    case 'update_csv': {
      const { header, rows } = project.readCsv(event.file)
      const hits = rows.filter((r) => Object.entries(event.match).every(([k, v]) => r.values[k] === v))
      for (const r of hits) Object.assign(r.values, event.set)
      project.writeCsv(event.file, header, rows)
      return `${event.file}: ${JSON.stringify(event.match)} changed to ${JSON.stringify(event.set)}`
    }
    case 'fail_once': {
      const state = project.state()
      state.fail_once[event.tool] = event.error
      project.setState(state)
      return `${event.tool} will fail once (${event.error})`
    }
  }
}

export function advanceDay(project: Project, db: AgentDb): DayResult {
  const { today, day } = project.today()
  const next = addDays(today, 1)
  const nextDay = day + 1
  project.setClock(next, nextDay)
  const events = (project.eventsFor(nextDay) as DayEvent[]).map((e) => applyEvent(project, e))

  // Wake waiting jobs: a new message since they started waiting, or the date they waited for.
  const woken: string[] = []
  const inbox = project.messages('inbox')
  for (const job of db.jobsWithStatus('waiting_event')) {
    const since = job.waiting?.since_date ?? today
    const fresh = inbox.filter((m) => m.date > since)
    const dateReached = Boolean(job.waiting?.until && next >= job.waiting.until)
    if (fresh.length === 0 && !dateReached) continue
    const news = fresh.length ? `New inbox messages since ${since}:\n${fresh.map((m) => `- ${m.file}: from ${m.from}, "${m.subject}"`).join('\n')}` : 'No new inbox messages.'
    db.transaction(() => {
      db.addAction({ jobId: job.id, kind: 'tool', name: 'wake_up', input: job.waiting, output: { day: nextDay, today: next, new_messages: fresh.map((m) => m.file), date_reached: dateReached }, status: 'done', day: next })
      const recap = jobRecap(db, job)
      job.messages.push({
        role: 'user',
        content: `Simulated day ${nextDay} (${next}). ${news}${dateReached ? `\nThe date you waited for (${job.waiting?.until}) has come.` : ''}\n\n${recap}\n\nContinue the job: handle what is new and keep your plan current with update_plan (add steps if needed; do not start a new plan). Then wait again if someone you contacted has not replied, or finish.`,
      })
      job.status = 'running'
      job.waiting = null
      db.saveJob(job)
    })
    woken.push(job.id)
  }
  return { today: next, day: nextDay, events, woken }
}
