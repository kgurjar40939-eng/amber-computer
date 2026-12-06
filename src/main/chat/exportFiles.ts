import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Writes a file into a folder without ever replacing one that is there: "Physics.md" becomes
 * "Physics (2).md", then "Physics (3).md". Returns the name it used.
 */
export async function writeNewFile(folder: string, baseName: string, extension: string, bytes: Buffer | string): Promise<string> {
  for (let n = 1; n < 1000; n++) {
    const name = n === 1 ? `${baseName}${extension}` : `${baseName} (${n})${extension}`
    try {
      // 'wx' fails if the file exists, so nothing is ever overwritten, even by a race.
      await writeFile(join(folder, name), bytes, { flag: 'wx' })
      return name
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error(`Too many files called ${baseName} in that folder`)
}
