// Restores sample-project/ to its starting state (day 1, 2026-12-01): rewrites the CSV and JSON
// files from scripts/sample/data.mjs, empties outbox/ and drafts/, removes later inbox messages,
// and deletes ./amber-jobs.db so jobs start fresh. The Word file, PDFs and photo are kept
// (make them with `npm run make-sample`). Run with: npm run reset-sample
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as data from './sample/data.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const project = process.env.AMBER_PROJECT ? resolve(process.env.AMBER_PROJECT) : join(root, 'sample-project')

/** One CSV line; fields with commas, quotes or line breaks are quoted. */
const csvLine = (cells) => cells.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(',')
const csv = (rows) => rows.map(csvLine).join('\n') + '\n'
const json = (value) => JSON.stringify(value, null, 2) + '\n'

/** Deletes everything inside a folder (but keeps the folder and a .gitkeep). */
async function emptyFolder(folder) {
  await mkdir(folder, { recursive: true })
  for (const name of await readdir(folder)) if (name !== '.gitkeep') await rm(join(folder, name), { recursive: true, force: true })
  await writeFile(join(folder, '.gitkeep'), '')
}

/** Writes the day-1 CSV, JSON, mailbox and events files into a project folder. */
export async function writeSampleFiles(project) {
  await mkdir(project, { recursive: true })
  await writeFile(join(project, 'submittal_log.csv'), csv(data.submittalLog))
  await writeFile(join(project, 'purchase_orders.csv'), csv(data.purchaseOrders))
  await writeFile(join(project, 'schedule.csv'), csv(data.schedule))
  await writeFile(join(project, 'lead_times.csv'), csv(data.leadTimes))
  await writeFile(join(project, 'vendors.csv'), csv(data.vendors))
  await writeFile(join(project, 'clock.json'), json({ today: data.START_DATE, day: 1 }))

  await emptyFolder(join(project, 'inbox'))
  for (const message of data.inbox) await writeFile(join(project, 'inbox', `${message.date}_${message.id}.json`), json(message))
  await emptyFolder(join(project, 'outbox'))
  await emptyFolder(join(project, 'drafts'))
  await emptyFolder(join(project, 'events'))
  for (const [day, list] of Object.entries(data.events)) await writeFile(join(project, 'events', `${day}.json`), json(list))
  // Event state (which one-time failures already happened) lives next to the clock.
  await rm(join(project, '.amber-state.json'), { force: true })
  await rm(join(project, 'outbox', 'orders'), { recursive: true, force: true })
}

export async function resetSample() {
  await writeSampleFiles(project)
  for (const suffix of ['', '-wal', '-shm']) await rm(join(root, `amber-jobs.db${suffix}`), { force: true })
  console.log(`Reset ${project} to day 1 (${data.START_DATE}) and removed ./amber-jobs.db`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await resetSample()
