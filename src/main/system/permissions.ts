import { realpath, stat } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { logActivity } from '../storage/db'
import { getSettings, updateSettings } from '../storage/settings'
import { grantFor, sensitiveReason, sensitiveRootsFromEnv } from './paths'

export const sensitiveRoots = (): ReturnType<typeof sensitiveRootsFromEnv> => sensitiveRootsFromEnv(process.env)

/** Resolves junctions and symlinks, so a link inside a granted folder cannot lead outside it. */
async function real(path: string): Promise<string> {
  return realpath(resolve(path))
}

export async function addGrant(path: string): Promise<string[]> {
  const info = await stat(path).catch(() => null)
  if (!info?.isDirectory()) throw new Error('That folder does not exist')
  const folder = await real(path)
  const reason = sensitiveReason(folder, sensitiveRoots())
  if (reason) throw new Error(`Amber will not use ${folder}: ${reason}.`)
  const grants = getSettings().files.grants
  if (grantFor(folder, grants)) return grants
  // A new grant that contains older ones replaces them.
  const kept = grants.filter((g) => !grantFor(g, [folder]))
  updateSettings({ files: { grants: [...kept, folder] } })
  logActivity('permissions', `Granted folder ${folder}`)
  return getSettings().files.grants
}

export function removeGrant(path: string): string[] {
  const grants = getSettings().files.grants.filter((g) => g.toLowerCase() !== path.toLowerCase())
  updateSettings({ files: { grants } })
  logActivity('permissions', `Removed folder ${path}`)
  return grants
}

/**
 * Returns the real path of an existing file or folder inside a granted folder, or throws a
 * readable error. `forNewFile` checks the parent folder instead (the file does not exist yet).
 */
export async function resolveGranted(path: string, { forNewFile = false } = {}): Promise<string> {
  const grants = getSettings().files.grants
  if (grants.length === 0) throw new Error('No folders are granted yet. Add one on the Files screen.')
  let target: string
  try {
    target = forNewFile ? resolve(await real(dirname(path)), resolve(path).split(/[\\/]/).pop() ?? '') : await real(path)
  } catch {
    throw new Error(`${path} does not exist`)
  }
  if (!grantFor(target, grants)) throw new Error(`${target} is outside the folders you granted. Grant its folder on the Files screen first.`)
  const reason = sensitiveReason(target, sensitiveRoots())
  if (reason) throw new Error(`Amber will not touch ${target}: ${reason}.`)
  return target
}
