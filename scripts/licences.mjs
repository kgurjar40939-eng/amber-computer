// Licence inventory: every third-party package that ships inside Amber Computer, with its licence text.
// Writes resources/THIRD_PARTY_NOTICES.txt (included in the installer).
// Fails if a shipped package has a copyleft or unknown licence. Run with: npm run licences
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

// Shipped = runtime dependencies of the main process + libraries bundled into the interface.
const roots = [...Object.keys(pkg.dependencies ?? {}), ...(pkg.amber?.bundled ?? [])]

const ALLOWED = /^(MIT|ISC|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|0BSD|CC0-1\.0|Unlicense|BlueOak-1\.0\.0|Python-2\.0|CC-BY-4\.0)$/

function findPackage(name, fromDir) {
  // Node's resolution: nested node_modules first, then upwards to the project root.
  let dir = fromDir
  for (;;) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (dir === root) return null
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent.endsWith('node_modules') ? dirname(parent) : parent
  }
}

function licenceText(dir) {
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(f))
  return file ? readFileSync(join(dir, file), 'utf8').trim() : null
}

function licenceOf(meta) {
  if (typeof meta.license === 'string') return meta.license
  if (meta.license?.type) return meta.license.type
  if (Array.isArray(meta.licenses)) return meta.licenses.map((l) => l.type ?? l).join(' OR ')
  return 'UNKNOWN'
}

const seen = new Map()
function visit(name, fromDir) {
  const dir = findPackage(name, fromDir)
  if (!dir) throw new Error(`Cannot find ${name} (needed from ${fromDir})`)
  const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const key = `${meta.name}@${meta.version}`
  if (seen.has(key)) return
  seen.set(key, { name: meta.name, version: meta.version, license: licenceOf(meta), text: licenceText(dir), homepage: meta.homepage ?? '' })
  for (const dep of Object.keys(meta.dependencies ?? {})) visit(dep, dir)
}
for (const name of roots) visit(name, root)

const packages = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
const problems = packages.filter((p) => !p.license.split(/\s+OR\s+|[()]/).some((l) => ALLOWED.test(l.trim())))
if (problems.length) {
  console.error('Licences that need a decision before shipping:')
  for (const p of problems) console.error(`  ${p.name}@${p.version}: ${p.license}`)
  process.exit(1)
}

const notices = [
  'Amber Computer — third-party notices',
  '',
  'Amber Computer itself is © 2026 Kartik Gurjar, all rights reserved (see LICENSE.txt). It includes',
  'the following open-source packages, each under its own licence. Electron and Chromium licences',
  'are in LICENSE.electron.txt and LICENSES.chromium.html next to Amber Computer.exe.',
  '',
  'Not included in this installer, downloaded only if you choose to on the Voice screen:',
  'sherpa-onnx (Apache-2.0, with an embedded GPL-3 component, espeak-ng), the Silero voice',
  'activity detector (MIT) and Whisper base models (MIT).',
  '',
  ...packages.flatMap((p) => ['='.repeat(78), `${p.name} ${p.version} — ${p.license}${p.homepage ? ` — ${p.homepage}` : ''}`, '', p.text ?? '(no licence file in the package; licence declared in package.json)', '']),
].join('\n')
writeFileSync(join(root, 'resources', 'THIRD_PARTY_NOTICES.txt'), notices)

const counts = packages.reduce((m, p) => m.set(p.license, (m.get(p.license) ?? 0) + 1), new Map())
console.log(`${packages.length} packages; ${[...counts].map(([l, n]) => `${l}: ${n}`).join(', ')}`)
