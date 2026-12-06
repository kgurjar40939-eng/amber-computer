import { useEffect, useState } from 'react'
import type { Diagnostics, HardwareInfo } from '@shared/types'
import { Card, Emblem, formatBytes, PageHead, Wordmark } from '../components/ui'
import { useStore } from '../store'
import { availableVoices, speak } from '../voice'

export function AboutScreen() {
  const appInfo = useStore((s) => s.appInfo)
  const [hardware, setHardware] = useState<HardwareInfo | null>(null)
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null)
  const [voices, setVoices] = useState(availableVoices())

  useEffect(() => {
    void window.amber.system.hardware().then(setHardware)
    void window.amber.system.diagnostics().then(setDiagnostics)
    const update = (): void => setVoices(availableVoices())
    window.speechSynthesis?.addEventListener('voiceschanged', update)
    return () => window.speechSynthesis?.removeEventListener('voiceschanged', update)
  }, [])

  const db = diagnostics?.database
  const hindi = voices.filter((v) => v.lang.toLowerCase().startsWith('hi')).length

  return (
    <div className="page">
      <PageHead title="About" />
      <div className="row" style={{ gap: 16 }}>
        <Emblem size={52} />
        <div>
          <Wordmark />
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Version {appInfo?.version}
          </p>
        </div>
      </div>

      <Card title="This computer">
        <dl className="facts">
          <dt>Processor</dt>
          <dd>{hardware ? `${hardware.cpu}, ${hardware.cores ?? '?'} cores and ${hardware.threads} threads` : 'Reading…'}</dd>
          <dt>Memory</dt>
          <dd>{hardware ? `${formatBytes(hardware.ramTotalBytes)} (${formatBytes(hardware.ramFreeBytes)} free)` : '…'}</dd>
          <dt>Graphics</dt>
          <dd>{hardware ? (hardware.gpu ?? 'Not detected') : '…'}</dd>
          <dt>Free disk</dt>
          <dd>{hardware ? formatBytes(hardware.diskFreeBytes) : '…'}</dd>
        </dl>
      </Card>

      <Card title="Checks">
        <dl className="facts">
          <dt>Database</dt>
          <dd>
            {!db
              ? 'Checking…'
              : db.ok
                ? `Working (SQLite ${db.sqliteVersion}, ${db.fts5 ? 'with full-text search' : 'full-text search missing'})`
                : `Problem: ${db.error}`}
          </dd>
          <dt>Windows voices</dt>
          <dd>
            {voices.length} found{hindi ? `, ${hindi} Hindi` : ', none Hindi'}{' '}
            <button type="button" className="btn ghost" onClick={() => speak('Hello, I am Amber.')} disabled={!voices.length}>
              Test
            </button>
          </dd>
          <dt>Data folder</dt>
          <dd>{appInfo?.dataDir}</dd>
          <dt>Built with</dt>
          <dd>
            Electron {appInfo?.electron}, Chromium {appInfo?.chromium}, Node.js {appInfo?.node}
          </dd>
        </dl>
      </Card>

      <Card>
        <p className="muted small" style={{ margin: 0 }}>
          Created for the Kaya AI Hackathon. Created by Kartik Gurjar, with Shlok Malik as assistant developer.
        </p>
      </Card>
    </div>
  )
}
