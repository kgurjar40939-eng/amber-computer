import { useEffect, type ReactNode } from 'react'
import { NotYet } from './components/NotYet'
import { Onboarding } from './components/Onboarding'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { Emblem } from './components/ui'
import { screenById, SETTINGS_TABS } from './screens'
import { useStore } from './store'

function SettingsLayout({ children }: { children: ReactNode }) {
  const screen = useStore((s) => s.screen)
  const setScreen = useStore((s) => s.setScreen)
  const active = screen === 'providers' ? 'models' : screen
  return (
    <div className="settings">
      <nav className="settings-nav" aria-label="Settings">
        <h1>Settings</h1>
        {SETTINGS_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`settings-tab${tab.id === active ? ' active' : ''}`}
            aria-current={tab.id === active ? 'page' : undefined}
            onClick={() => setScreen(tab.id)}
          >
            <tab.icon aria-hidden />
            {tab.label}
          </button>
        ))}
      </nav>
      <div className="settings-body">{children}</div>
    </div>
  )
}

export function App() {
  const ready = useStore((s) => s.ready)
  const startupError = useStore((s) => s.startupError)
  const screen = useStore((s) => s.screen)
  const onboarded = useStore((s) => s.settings.onboarded)
  const init = useStore((s) => s.init)
  const theme = useStore((s) => s.settings.theme)

  useEffect(() => {
    void init()
  }, [init])

  // Light or dark: every colour comes from the tokens in tokens.css, switched by this attribute.
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  if (startupError) {
    return (
      <div className="notyet" role="alert">
        <Emblem size={48} />
        <h1>Amber could not start</h1>
        <p>{startupError}</p>
        <p className="small">Quit Amber from the tray and open it again. If this keeps happening, Settings → Privacy can reset Amber's data.</p>
      </div>
    )
  }
  if (!ready) return null

  const def = screenById(screen)
  const Screen = def.component
  const content = Screen ? <Screen /> : <NotYet screen={def} />

  return (
    <div className="app">
      <Sidebar />
      <div className="main">
        <TopBar />
        <main className="screen">{def.area === 'settings' ? <SettingsLayout>{content}</SettingsLayout> : content}</main>
      </div>
      {!onboarded && <Onboarding />}
    </div>
  )
}
