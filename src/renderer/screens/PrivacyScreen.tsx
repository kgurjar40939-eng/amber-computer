import { useEffect, useState } from 'react'
import type { ActivityEntry, ProviderInfo } from '@shared/types'
import { Card, errorText, Notice, PageHead } from '../components/ui'
import { useStore } from '../store'

export function PrivacyScreen() {
  const settings = useStore((s) => s.settings)
  const appInfo = useStore((s) => s.appInfo)
  const [activity, setActivity] = useState<ActivityEntry[]>([])
  const [providers, setProviders] = useState<ProviderInfo[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.amber.app.activity(100).then(setActivity).catch(() => undefined)
    void window.amber.providers.list().then(setProviders).catch(() => undefined)
  }, [])

  const cloud = providers.filter((p) => p.enabled && p.hasKey)
  const cloudInUse = settings.ai.mode !== 'local' && cloud.length > 0

  const deleteAll = async (): Promise<void> => {
    setError(null)
    try {
      await window.amber.app.deleteAllData()
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <div className="page">
      <PageHead title="Privacy" hint="What Amber keeps, what goes online, and how to delete it." />
      {error && <Notice kind="error">{error}</Notice>}

      <Card title="What is stored on this computer" hint={appInfo?.dataDir}>
        <ul className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
          <li>Your settings</li>
          <li>Your chats, memories, and the search index for your notes</li>
          <li>Online AI keys, encrypted by Windows</li>
          <li>The voice download and Hermes's data, if you use them</li>
        </ul>
      </Card>

      <Card title="What goes online">
        {cloudInUse ? (
          <Notice kind="warn">
            When online AI answers, your messages go to {cloud.map((p) => p.name).join(', ')}. Notes, files and pictures are{' '}
            {settings.ai.allowCloudForPrivate ? 'shared too' : 'not shared'}. Your voice never goes online.
          </Notice>
        ) : (
          <Notice kind="ok">Nothing. Everything happens on this computer. Amber sends no usage data and does not check for updates.</Notice>
        )}
        <p className="muted small">
          Models and the voice engine only download when you press Download. Hermes uses the internet when you ask it to browse.
        </p>
      </Card>

      <Card title="Activity" hint="A record of what Amber has done: downloads, blocked requests, file and automation actions.">
        {activity.length === 0 ? (
          <p className="muted">No activity yet.</p>
        ) : (
          <table className="table">
            <tbody>
              {activity.map((a) => (
                <tr key={a.id}>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>
                    {new Date(a.at).toLocaleString('en-GB')}
                  </td>
                  <td>
                    <span className="tag">{a.kind}</span>
                  </td>
                  <td className="small selectable">{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Delete all Amber data" hint="Removes everything above and restarts Amber. Your Obsidian notes and downloaded models stay.">
        <div>
          <button type="button" className="btn danger" onClick={() => void deleteAll()}>
            Delete all data…
          </button>
        </div>
      </Card>
    </div>
  )
}
