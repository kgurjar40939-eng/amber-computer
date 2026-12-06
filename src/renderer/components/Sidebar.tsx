import { PanelLeftClose, PanelLeftOpen, Pause, Pin, Play, Settings, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Conversation } from '@shared/types'
import { NAV_GROUPS, NAV_UNGROUPED, screenById } from '../screens'
import { onAmberEvent, useStore } from '../store'
import { Emblem, Wordmark } from './ui'

function NavButton({
  label,
  icon: Icon,
  active,
  onClick,
  collapsed,
}: {
  label: string
  icon: React.ComponentType<{ 'aria-hidden'?: boolean }>
  active: boolean
  onClick(): void
  collapsed: boolean
}) {
  return (
    <button
      type="button"
      className={`nav-item${active ? ' active' : ''}`}
      aria-current={active ? 'page' : undefined}
      aria-label={label}
      title={collapsed ? label : undefined}
      onClick={onClick}
    >
      <Icon aria-hidden />
      <span className="label">{label}</span>
    </button>
  )
}

export function Sidebar() {
  const screen = useStore((s) => s.screen)
  const setScreen = useStore((s) => s.setScreen)
  const collapsed = useStore((s) => s.settings.sidebarCollapsed)
  const updateSettings = useStore((s) => s.updateSettings)
  const conversationId = useStore((s) => s.conversationId)
  const historyVersion = useStore((s) => s.historyVersion)
  const status = useStore((s) => s.status)
  const { newConversation, openConversation } = useStore.getState()
  const [recents, setRecents] = useState<Conversation[]>([])
  // The number of approvals waiting, shown next to Approvals and kept current as jobs change.
  const [pendingApprovals, setPendingApprovals] = useState(0)
  useEffect(() => {
    const load = (): void => void window.amber.jobs.approvals().then((list) => setPendingApprovals(list.length)).catch(() => undefined)
    load()
    return onAmberEvent((event) => {
      if (event.type === 'jobs:update') load()
    })
  }, [])

  useEffect(() => {
    void window.amber.chat
      .list('')
      .then((list) => setRecents(list.slice(0, 30)))
      .catch(() => undefined)
  }, [historyVersion])

  const inSettings = screenById(screen).area === 'settings'

  /** Deletes a chat from Recents after asking; an open chat is replaced by a new one. */
  const removeChat = async (c: Conversation): Promise<void> => {
    if (!window.confirm(`Delete the chat "${c.title}"? This cannot be undone.`)) return
    await window.amber.chat.remove(c.id)
    if (useStore.getState().conversationId === c.id) newConversation(null)
    useStore.setState((s) => ({ historyVersion: s.historyVersion + 1 }))
  }

  const togglePause = async (): Promise<void> => {
    if (!status) return
    useStore.setState({ status: await window.amber.status.setPaused(!status.paused) })
  }

  return (
    <nav className={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label="Amber">
      <div className="sidebar-top">
        <div className="brand" aria-hidden={collapsed}>
          <Emblem size={22} />
          {!collapsed && <Wordmark />}
        </div>
        <button
          type="button"
          className="btn ghost icon nav-collapse"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => void updateSettings({ sidebarCollapsed: !collapsed })}
        >
          {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
        </button>
      </div>

      <div className="sidebar-section">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="nav-group" role="group" aria-label={group.title}>
            {!collapsed && <div className="sidebar-heading">{group.title}</div>}
            {group.screens.map((item) => (
              <NavButton
                key={item.id}
                label={item.id === 'approvals' && pendingApprovals > 0 ? `${item.label} (${pendingApprovals})` : item.label}
                icon={item.icon}
                active={screen === item.id}
                collapsed={collapsed}
                onClick={() => {
                  // Chat opens a fresh conversation.
                  if (item.id === 'chat') newConversation(null)
                  setScreen(item.id)
                }}
              />
            ))}
          </div>
        ))}
        {NAV_UNGROUPED.map((item) => (
          <NavButton key={item.id} label={item.label} icon={item.icon} active={screen === item.id} collapsed={collapsed} onClick={() => setScreen(item.id)} />
        ))}
      </div>

      {!collapsed && (
        <div className="sidebar-section recents" role="group" aria-label="Recent chats">
          <div className="sidebar-heading">Recents</div>
          {recents.length === 0 ? (
            <p className="sidebar-empty">Your conversations will appear here.</p>
          ) : (
            recents.map((c) => (
              <div key={c.id} className="recent-row">
                <button
                  type="button"
                  className={`recent${screen === 'chat' && c.id === conversationId ? ' active' : ''}`}
                  onClick={() => void openConversation(c.id)}
                  title={c.title}
                >
                  <span className="recent-title">{c.title}</span>
                  {c.pinnedAt !== null && <Pin className="pin-mark" aria-label="Pinned" />}
                </button>
                <button type="button" className="btn ghost icon recent-del" onClick={() => void removeChat(c)} title="Delete this chat" aria-label={`Delete chat: ${c.title}`}>
                  <Trash2 aria-hidden />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      <div className="sidebar-footer">
        <button
          type="button"
          className={`nav-item${inSettings ? ' active' : ''}`}
          aria-label="Settings"
          title={collapsed ? 'Settings' : undefined}
          onClick={() => setScreen(inSettings ? screen : 'settings')}
        >
          <Settings aria-hidden />
          <span className="label">Settings</span>
        </button>
        {status && (
          <button
            type="button"
            className={`btn ghost icon pause-btn${status.paused ? ' paused' : ''}`}
            onClick={() => void togglePause()}
            aria-label={status.paused ? 'Resume Amber' : 'Pause Amber'}
            title={status.paused ? 'Resume Amber' : 'Pause Amber: stops voice, Hermes, automation and all AI requests'}
          >
            {status.paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          </button>
        )}
      </div>
    </nav>
  )
}
