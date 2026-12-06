import { Hourglass } from 'lucide-react'
import type { ScreenDef } from '../screens'

/** Shown only for a screen that is not built yet (none at the moment). */
export function NotYet({ screen }: { screen: ScreenDef }) {
  return (
    <div className="notyet">
      <Hourglass aria-hidden />
      <h1>{screen.label}</h1>
      <p>Not available yet.</p>
      <p className="small">{screen.description}</p>
    </div>
  )
}
