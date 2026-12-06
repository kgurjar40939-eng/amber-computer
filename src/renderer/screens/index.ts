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
  LifeBuoy,
  MessagesSquare,
  Mic,
  Settings,
  ShieldCheck,
  SquarePen,
  Zap,
  type LucideIcon,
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
import { JobsScreen } from './JobsScreen'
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
  phase?: number
}

// Amber shows Jobs, Chat, Files, Settings (General, AI models, Voice) and About. The other
// screens are hidden from the navigation (hidden: true) but their code is kept.
export const SCREENS: ScreenDef[] = [
  { id: 'jobs', label: 'Jobs', area: 'main', icon: Briefcase, description: 'Give Amber a job and follow every step.', component: JobsScreen },
  { id: 'chat', label: 'Chat', area: 'main', icon: SquarePen, description: 'Ask about documents and photos.', component: ChatScreen },
  { id: 'files', label: 'Files', area: 'main', icon: FolderOpen, description: 'Read and summarise files in folders you choose.', component: FilesScreen },
  { id: 'about', label: 'About', area: 'main', icon: Info, description: 'Version and checks.', component: AboutScreen },

  { id: 'history', label: 'Chats', area: 'main', icon: MessagesSquare, description: 'All your conversations.', component: HistoryScreen, hidden: true },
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
/** The main entries in the sidebar, in order. */
export const NAV_SCREENS = SCREENS.filter((s) => s.area === 'main' && !s.hidden)
