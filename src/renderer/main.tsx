import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { PrintApp } from './PrintApp'
import { QuickApp } from './QuickApp'
import './styles/tokens.css'
import './styles/app.css'

// The same page is the main window, the quick chat window (#quick), or the hidden page that lays
// out a chat for PDF export (#print=<conversation id>).
const hash = window.location.hash
const quick = hash === '#quick'
const printId = hash.startsWith('#print=') ? decodeURIComponent(hash.slice('#print='.length)) : null
if (quick) document.body.classList.add('quick-window')
if (printId) document.body.classList.add('print-window')

createRoot(document.getElementById('root')!).render(
  <StrictMode>{printId ? <PrintApp conversationId={printId} /> : quick ? <QuickApp /> : <App />}</StrictMode>,
)
