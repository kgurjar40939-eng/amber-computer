// Renders the emblem SVGs to PNG at every icon size using Electron's own browser engine,
// then packs them into resources/icon.ico (app) and resources/tray.ico (tray).
// Run with: npm run icons
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow } from 'electron'
import { buildIco } from './ico.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// The bold single-colour emblem reads better at tiny sizes; the two-tone one above 32 px.
const APP_ICON = [
  { file: 'amber-emblem-mono.svg', sizes: [16, 24, 32] },
  { file: 'amber-emblem.svg', sizes: [48, 64, 128, 256] },
]
const TRAY_ICON = [{ file: 'amber-emblem-mono.svg', sizes: [16, 32] }]

/** Runs inside the hidden page: draws each SVG onto a canvas per size, returns PNG data URLs. */
async function renderInPage(jobs) {
  const out = []
  for (const { svg, sizes } of jobs) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    const img = new Image()
    img.src = url
    await img.decode()
    for (const size of sizes) {
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      canvas.getContext('2d').drawImage(img, 0, 0, size, size)
      out.push({ size, dataUrl: canvas.toDataURL('image/png') })
    }
    URL.revokeObjectURL(url)
  }
  return out
}

async function render(window, spec) {
  const jobs = []
  for (const { file, sizes } of spec) {
    jobs.push({ svg: await readFile(resolve(root, 'brand', file), 'utf8'), sizes })
  }
  const rendered = await window.webContents.executeJavaScript(
    `(${renderInPage.toString()})(${JSON.stringify(jobs)})`,
  )
  return rendered.map(({ size, dataUrl }) => ({
    size,
    png: Buffer.from(dataUrl.split(',')[1], 'base64'),
  }))
}

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  await window.loadURL('data:text/html,<!doctype html><title>icons</title>')
  const outDir = resolve(root, 'resources')
  await mkdir(outDir, { recursive: true })
  await writeFile(resolve(outDir, 'icon.ico'), buildIco(await render(window, APP_ICON)))
  await writeFile(resolve(outDir, 'tray.ico'), buildIco(await render(window, TRAY_ICON)))
  console.log('Wrote resources/icon.ico and resources/tray.ico')
  app.quit()
})
