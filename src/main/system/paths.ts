// Path rules shared by the file assistant and automation. Pure functions (no Electron), so
// they are unit tested directly in tests/permissions.test.ts.
import { isAbsolute, parse, relative, resolve, sep } from 'node:path'

/** Folder names that hold credentials, wherever they appear. */
const SECRET_SEGMENTS = ['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.password-store']

export interface SensitiveRoots {
  windows: string
  programFiles: string[]
  programData: string
  home: string
  appData: string[]
}

export function sensitiveRootsFromEnv(env: NodeJS.ProcessEnv): SensitiveRoots {
  const home = env.USERPROFILE ?? 'C:\\Users\\Default'
  return {
    windows: env.SystemRoot ?? 'C:\\Windows',
    programFiles: [env.ProgramFiles ?? 'C:\\Program Files', env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'],
    programData: env.ProgramData ?? 'C:\\ProgramData',
    home,
    appData: [env.APPDATA ?? `${home}\\AppData\\Roaming`, env.LOCALAPPDATA ?? `${home}\\AppData\\Local`, `${home}\\AppData`],
  }
}

/**
 * Absolute, lower-case, without a trailing separator — except for a drive root, which keeps
 * its backslash: "C:" on its own means "the current folder on drive C", not the drive.
 */
const norm = (p: string): string => {
  const full = resolve(p)
  const { root } = parse(full)
  return (full.length > root.length ? full.replace(/[\\/]+$/, '') : full).toLowerCase()
}

/** True when `child` is `parent` itself or inside it. "C:\data2" is not inside "C:\data". */
export function isInside(child: string, parent: string): boolean {
  const rel = relative(norm(parent), norm(child))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/**
 * Why a path is off limits, or null. Covers Windows, Program Files, ProgramData, every
 * AppData folder (other apps' data and browser profiles), credential folders, drive roots,
 * the Users folder and your whole home folder (grant a folder inside it instead).
 */
export function sensitiveReason(path: string, roots: SensitiveRoots): string | null {
  const p = norm(path)
  if (p === parse(p).root.toLowerCase()) return 'a whole drive is too broad; choose a folder'
  if (isInside(p, roots.windows)) return 'Windows system folder'
  if (roots.programFiles.some((r) => isInside(p, r))) return 'installed programs'
  if (isInside(p, roots.programData)) return 'ProgramData (shared app data)'
  if (roots.appData.some((r) => isInside(p, r))) return 'AppData (other apps’ data and browser profiles)'
  if (p.split(sep).some((s) => SECRET_SEGMENTS.includes(s))) return 'a credentials folder'
  if (p === norm(roots.home)) return 'your whole home folder is too broad; choose a folder inside it'
  if (p === norm(resolve(roots.home, '..'))) return 'the Users folder'
  return null
}

/** The grant that contains `path`, or null. */
export function grantFor(path: string, grants: string[]): string | null {
  return grants.find((g) => isInside(path, g)) ?? null
}

// ---------------------------------------------------------------- automation commands

const BLOCKED_COMMAND_PATTERNS: [RegExp, string][] = [
  [/\\windows\\|%systemroot%|\$env:systemroot|\bsystem32\b/i, 'mentions the Windows system folder'],
  [/program\s*files|%programfiles|\$env:programfiles|programdata/i, 'mentions installed programs or ProgramData'],
  [/appdata|%appdata%|%localappdata%|\$env:(local)?appdata/i, 'mentions AppData'],
  [/\.ssh|\.gnupg|\.aws\b|\.azure\b|credential|cmdkey|vaultcmd|dpapi/i, 'touches credentials'],
  [/\b(hklm|hkcu|hkey_)|\breg(\.exe)?\s+(add|delete|import)|set-itemproperty\s+.*hk/i, 'changes the registry'],
  [/\b(format|diskpart|bcdedit|vssadmin|cipher\s+\/w|takeown|icacls)\b/i, 'disk, boot or permission tools'],
  [/set-executionpolicy|set-mppreference|netsh\s+advfirewall|disable-|uninstall-|stop-service|sc(\.exe)?\s+(stop|delete|config)/i, 'changes security or system settings'],
  [/\b(shutdown|restart-computer|stop-computer|logoff)\b/i, 'shuts down or restarts Windows'],
  [/invoke-expression|\biex\b|downloadstring|invoke-webrequest|\biwr\b|start-bitstransfer|curl(\.exe)?\s|wget\b/i, 'downloads or runs code from elsewhere'],
  [/-encodedcommand|\s-enc\s|frombase64string/i, 'hides what it runs'],
  [/remove-item\s+.*-recurse.*\s[a-z]:\\?\s*$|rm\s+-rf?\s+\/|rd\s+\/s\s+[a-z]:\\?\s*$/i, 'deletes a whole drive'],
]

/**
 * Commands Amber refuses to run even with your approval. This is a guard rail against obvious
 * damage, not a sandbox: the real protection is that you read each command before running it.
 */
export function commandBlockedReason(command: string): string | null {
  for (const [pattern, reason] of BLOCKED_COMMAND_PATTERNS) if (pattern.test(command)) return reason
  return null
}
