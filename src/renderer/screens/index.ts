import {
  BookOpen,
  Bot,
  Briefcase,
  Brain,
  Cpu,
  Feather,
  FolderKanban,
  FolderOpen,
  Info,
  LayoutDashboard,
  ScrollText,
  ShieldQuestion,
  LifeBuoy,
  MessagesSquare,
  Mic,
  Settings,
  ShieldCheck,
  SquarePen,
  Zap,
  type LucideIcon,
  Radio,
} from 'lucide-react'
import type { ComponentType } from 'react'
import type { ScreenId } from '@shared/types'
import { AboutScreen } from './AboutScreen'
import { AgentsScreen } from './AgentsScreen'
import { AiScreen } from './AiScreen'
import { AutomationScreen } from './AutomationScreen'
import { ChatScreen } from './ChatScreen'
import { FilesScreen } from './FilesScreen'
import { HelpScreen } from './HelpScreen'
import { HermesScreen } from './HermesScreen'
import { HistoryScreen } from './HistoryScreen'
import { ApprovalsScreen } from './ApprovalsScreen'
import { AuditScreen } from './AuditScreen'
import { JobsScreen } from './JobsScreen'
import { LiveScreen } from './LiveScreen'
import { OverviewScreen } from './OverviewScreen'
import { MemoryScreen } from './MemoryScreen'
import { ObsidianScreen } from './ObsidianScreen'
import { PrivacyScreen } from './PrivacyScreen'
import { ProjectsScreen } from './ProjectsScreen'
import { SettingsScreen } from './SettingsScreen'
import { VoiceScreen } from './VoiceScreen'

/** main: chat and the chat list · feature: the Features section · settings: tabs inside Settings. */
export type ScreenArea = 'main' | 'feature' | 'settings'

export interface ScreenDef {
  id: ScreenId
  label: string
  area: ScreenArea
  icon: LucideIcon
  description: string
  component: ComponentType | null
  /** Not shown as its own entry (an older link that now opens another screen). */
  hidden?: boolean
  /** The sidebar section it is listed under. */
  group?: 'Workspace' | 'Governance'
  phase?: number
}

// The sidebar lists only screens that work: Workspace (Overview, Command Center, Chat, Files) and
// Governance (Approvals, Audit and Activity), then About; Settings is at the bottom. Older screens
// are hidden from the navigation (hidden: true) but their code is kept.
export const SCREENS: ScreenDef[] = [
  { id: 'jobs', label: 'Command Center', area: 'main', group: 'Workspace', icon: Briefcase, description: 'Tell Amber what needs doing and follow every step.', component: JobsScreen },
  { id: 'overview', label: 'Overview', area: 'main', group: 'Workspace', icon: LayoutDashboard, description: 'What needs attention, with where each number comes from.', component: OverviewScreen },
  { id: 'live', label: 'Live monitor', area: 'main', group: 'Workspace', icon: Radio, description: 'Stream simulated site deliveries and flag problems as they arrive.', component: LiveScreen },
  { id: 'chat', label: 'Chat', area: 'main', group: 'Workspace', icon: SquarePen, description: 'Ask about documents and photos.', component: ChatScreen },
  { id: 'files', label: 'Files', area: 'main', group: 'Workspace', icon: FolderOpen, description: 'Read and summarise files in folders you choose.', component: FilesScreen },
  { id: 'approvals', label: 'Approvals', area: 'main', group: 'Governance', icon: ShieldQuestion, description: 'Every action waiting for your decision.', component: ApprovalsScreen },
  { id: 'audit', label: 'Audit and Activity', area: 'main', group: 'Governance', icon: ScrollText, description: 'Who did what, when, and whether the record is intact.', component: AuditScreen },
  { id: 'about', label: 'About', area: 'main', icon: Info, description: 'Version and checks.', component: AboutScreen },

  { id: 'history', label: 'Chats', area: 'main', group: 'Workspace', icon: MessagesSquare, description: 'All your conversations: search, rename, export or delete them.', component: HistoryScreen },
  { id: 'projects', label: 'Projects', area: 'main', icon: FolderKanban, description: 'Chats that share instructions and documents.', component: ProjectsScreen, hidden: true },
  { id: 'obsidian', label: 'Notes', area: 'feature', icon: BookOpen, description: 'Answers from your Obsidian notes.', component: ObsidianScreen, hidden: true },
  { id: 'memory', label: 'Memory', area: 'feature', icon: Brain, description: 'What Amber remembers about you.', component: MemoryScreen, hidden: true },
  { id: 'agents', label: 'Agents', area: 'feature', icon: Bot, description: 'Answer styles, saved prompts and coding agents.', component: AgentsScreen, hidden: true },
  { id: 'hermes', label: 'Hermes', area: 'feature', icon: Feather, description: 'An agent that can browse, use tools and run skills.', component: HermesScreen, hidden: true },
  { id: 'automation', label: 'Automation', area: 'feature', icon: Zap, description: 'Let Amber carry out tasks, one approved step at a time.', component: AutomationScreen, hidden: true },

  { id: 'settings', label: 'General', area: 'settings', icon: Settings, description: 'Window, start-up and notifications.', component: SettingsScreen },
  { id: 'models', label: 'AI models', area: 'settings', icon: Cpu, description: 'Which AI answers you, on this computer or online.', component: AiScreen },
  { id: 'voice', label: 'Voice', area: 'settings', icon: Mic, description: 'Speech recognition and spoken replies.', component: VoiceScreen },
  { id: 'privacy', label: 'Privacy', area: 'settings', icon: ShieldCheck, description: 'What is stored, what leaves the computer, and deleting it.', component: PrivacyScreen, hidden: true },
  { id: 'help', label: 'Help', area: 'settings', icon: LifeBuoy, description: 'Step-by-step setup guides.', component: HelpScreen, hidden: true },
  // Online AI services now live on the AI models tab.
  { id: 'providers', label: 'AI models', area: 'settings', icon: Cpu, description: 'Online AI services.', component: AiScreen, hidden: true },
]

export const screenById = (id: ScreenId): ScreenDef => SCREENS.find((s) => s.id === id) ?? SCREENS[0]
export const SETTINGS_TABS = SCREENS.filter((s) => s.area === 'settings' && !s.hidden)
/** The sidebar sections, in order, and the entries listed without a section (About). */
export const NAV_GROUPS = (['Workspace', 'Governance'] as const).map((title) => ({ title, screens: SCREENS.filter((s) => s.group === title && !s.hidden) }))
export const NAV_UNGROUPED = SCREENS.filter((s) => s.area === 'main' && !s.group && !s.hidden)
