import { FolderOpen } from 'lucide-react'
import { useState } from 'react'
import { QUICK_HOTKEYS } from '@shared/settings'
import type { QuickHotkey } from '@shared/types'
import { Card, errorText, Notice, PageHead, Setting, Switch } from '../components/ui'
import { useStore } from '../store'

export function SettingsScreen() {
  const settings = useStore((s) => s.settings)
  const appInfo = useStore((s) => s.appInfo)
  const updateSettings = useStore((s) => s.updateSettings)
  const [message, setMessage] = useState<string | null>(null)
  const [instructions, setInstructions] = useState(settings.profile.instructions)
  const [saved, setSaved] = useState(false)

  return (
    <div className="page">
      <PageHead title="General" />
      {message && <Notice kind="error">{message}</Notice>}
      <Card title="Appearance">
        <Setting title="Theme" hint="Light is easier to read in bright offices; dark is easier on the eyes at night.">
          <div className="segmented" role="group" aria-label="Theme">
            {(['light', 'dark'] as const).map((t) => (
              <button key={t} type="button" className={settings.theme === t ? 'active' : ''} aria-pressed={settings.theme === t} onClick={() => void updateSettings({ theme: t })}>
                {t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
        </Setting>
      </Card>
      <Card title="Custom instructions" hint="What Amber should know about you and how it should answer. Used in every chat.">
        <textarea
          className="textarea"
          value={instructions}
          maxLength={3000}
          placeholder="e.g. I'm a student in Delhi. Keep answers short and simple, and explain new words."
          aria-label="Custom instructions"
          onChange={(e) => {
            setInstructions(e.target.value)
            setSaved(false)
          }}
          onBlur={() => {
            if (instructions === settings.profile.instructions) return
            void updateSettings({ profile: { instructions } }).then(() => setSaved(true))
          }}
        />
        {saved && <p className="muted small">Saved.</p>}
      </Card>
      <Card title="Quick chat" hint="Open a small Amber window from any app with a keyboard shortcut.">
        <Setting title="Shortcut">
          <select
            className="select"
            style={{ width: 200 }}
            value={settings.quick.hotkey}
            onChange={(e) => void updateSettings({ quick: { hotkey: e.target.value as QuickHotkey } })}
            aria-label="Quick chat shortcut"
          >
            {QUICK_HOTKEYS.map((k) => (
              <option key={k} value={k}>
                {k === 'off' ? 'Off' : k.replace(/\+/g, ' + ')}
              </option>
            ))}
          </select>
        </Setting>
      </Card>
      <Card title="Window and start-up">
        <Setting title="Keep Amber in the tray when the window closes" hint="Amber keeps running next to the clock. Right-click its icon there to quit.">
          <Switch checked={settings.closeToTray} label="Keep Amber in the tray when the window closes" onChange={(v) => void updateSettings({ closeToTray: v })} />
        </Setting>
        <Setting
          title="Start Amber when I sign in to Windows"
          hint={appInfo?.packaged ? undefined : 'Works in the installed app.'}
        >
          <Switch
            checked={settings.launchAtLogin}
            disabled={!appInfo?.packaged}
            label="Start Amber when I sign in to Windows"
            onChange={(v) => void updateSettings({ launchAtLogin: v })}
          />
        </Setting>
        <Setting title="Show Windows notifications">
          <div className="row">
            <button type="button" className="btn" disabled={!settings.notifications} onClick={() => void window.amber.app.notifyTest()}>
              Test
            </button>
            <Switch checked={settings.notifications} label="Show Windows notifications" onChange={(v) => void updateSettings({ notifications: v })} />
          </div>
        </Setting>
      </Card>
      <Card title="Data folder" hint="Your settings, chats, memories, saved keys and the voice download.">
        <div className="row">
          <code className="grow selectable">{appInfo?.dataDir}</code>
          <button
            type="button"
            className="btn"
            onClick={() => void window.amber.app.openDataDir().catch((e) => setMessage(errorText(e)))}
          >
            <FolderOpen aria-hidden /> Open folder
          </button>
        </div>
      </Card>
    </div>
  )
}
