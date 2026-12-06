import { execFile } from 'node:child_process'
import { statfs } from 'node:fs/promises'
import { cpus, freemem, totalmem } from 'node:os'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { HardwareInfo } from '@shared/types'

const run = promisify(execFile)

let physicalCores: number | null | undefined

/** Windows reports physical cores through CIM; os.cpus() only knows logical threads. */
async function readPhysicalCores(): Promise<number | null> {
  if (physicalCores !== undefined) return physicalCores
  try {
    const { stdout } = await run(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_Processor | Measure-Object -Property NumberOfCores -Sum).Sum'],
      { windowsHide: true, timeout: 10_000 },
    )
    const n = Number.parseInt(stdout.trim(), 10)
    physicalCores = Number.isFinite(n) && n > 0 ? n : null
  } catch {
    physicalCores = null
  }
  return physicalCores
}

async function readGpu(): Promise<string | null> {
  try {
    const info = (await app.getGPUInfo('basic')) as { gpuDevice?: { active?: boolean; deviceString?: string; description?: string }[] }
    const devices = info.gpuDevice ?? []
    const active = devices.find((d) => d.active) ?? devices[0]
    return active?.deviceString || active?.description || null
  } catch {
    return null
  }
}

async function readDiskFree(): Promise<number> {
  try {
    const stats = await statfs(app.getPath('userData'))
    return stats.bavail * stats.bsize
  } catch {
    return 0
  }
}

/** Re-read from the OS on every call, so the Models screen always reflects free RAM now. */
export async function hardwareInfo(): Promise<HardwareInfo> {
  const list = cpus()
  const [cores, gpu, diskFreeBytes] = await Promise.all([readPhysicalCores(), readGpu(), readDiskFree()])
  return {
    cpu: list[0]?.model.trim() ?? 'Unknown CPU',
    cores,
    threads: list.length,
    ramTotalBytes: totalmem(),
    ramFreeBytes: freemem(),
    diskFreeBytes,
    gpu,
  }
}
