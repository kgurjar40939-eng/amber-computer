import { useEffect, useState } from 'react'
import type { MemoryFact, SpecialistInfo } from '@shared/jobs'
import { onAmberEvent } from '../store'
import { Card } from './ui'

// Two panels under the jobs: the specialists (with their input and output) and project memory.

export function SpecialistsPanel() {
  const [specialists, setSpecialists] = useState<SpecialistInfo[]>([])
  useEffect(() => {
    void window.amber.jobs.specialists().then(setSpecialists)
  }, [])
  return (
    <Card title="Specialists" hint="The agent calls one only when a step needs it. Every call is logged with how its output was checked.">
      {specialists.map((s) => (
        <div key={s.name} className="finding">
          <div className="row">
            <strong>{s.name}</strong>
            <span className={`tag ${s.kind === 'AI' ? 'warn' : 'good'}`}>{s.kind}</span>
          </div>
          <span className="small">{s.purpose}</span>
          <span className="source-line">Input: {Object.keys((s.input_schema.properties ?? {}) as object).join(', ')}</span>
          <span className="source-line">Output: {s.output}</span>
        </div>
      ))}
    </Card>
  )
}

export function MemoryPanel() {
  const [facts, setFacts] = useState<MemoryFact[]>([])
  useEffect(() => {
    const load = (): void => void window.amber.jobs.memory().then(setFacts)
    load()
    return onAmberEvent((event) => {
      if (event.type === 'jobs:update') load()
    })
  }, [])
  return (
    <Card title="Project memory" hint="Facts saved by jobs for later jobs. Each has its source; later jobs see them as background, never as new findings.">
      {facts.length === 0 && <p className="muted small">Nothing remembered yet.</p>}
      {facts.map((f) => (
        <div key={f.id} className="finding">
          <span>
            #{f.id} {f.fact}
          </span>
          <span className="source-line">
            Source: {f.source}
            {f.createdByJob ? ` · saved by ${f.createdByJob}` : ''}
          </span>
        </div>
      ))}
    </Card>
  )
}
