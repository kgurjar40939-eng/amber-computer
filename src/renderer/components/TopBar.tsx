import { useStore } from '../store'

/**
 * The strip above the content: the window's drag area, the conversation title in chat, and
 * notices that apply everywhere (paused, or answering locally because online AI failed).
 * The native minimise / maximise / close buttons sit at its right edge.
 */
export function TopBar() {
  const status = useStore((s) => s.status)
  const screen = useStore((s) => s.screen)
  const title = useStore((s) => s.conversationTitle)
  const localModel = useStore((s) => s.settings.ai.localModel)

  return (
    <>
      <header className="titlebar">
        <span className="titlebar-title">{screen === 'chat' && title ? title : ''}</span>
      </header>
      {status?.paused && (
        <div className="banner paused" role="status">
          Amber is paused: no AI replies, voice, Hermes or automation until you resume it (the button next to Settings).
        </div>
      )}
      {!status?.paused && status?.fallbackReason && (
        <div className="banner" role="status">
          {status.mode === 'hybrid' ? `Answering on this computer with ${localModel}. ${status.fallbackReason}` : status.fallbackReason}
        </div>
      )}
    </>
  )
}
