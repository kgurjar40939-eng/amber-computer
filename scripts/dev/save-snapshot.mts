// Saves the finished jobs of an interrupted make-demo-snapshot run as demo-snapshot/.
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Agent } from '../../src/agent'

const work = process.argv[2]!
const agent = new Agent({ dbPath: join(work, 'amber-jobs.db'), projectDir: join(work, 'sample-project'), model: async () => { throw new Error('no model') } })
for (const j of agent.listJobs()) {
  if (j.status !== 'done') {
    console.log('deleting unfinished', j.id, j.status, j.goal.slice(0, 50))
    agent.deleteJob(j.id)
  }
}
console.log('jobs:', agent.listJobs().map((j) => `${j.id} ${j.status}`).join(', '))
const a = agent.getAudit()
console.log('audit events', a.events.length, 'intact', a.verified.ok, '| memory', agent.getMemory().length, '| day', JSON.stringify(agent.today()))
agent.close()

const out = resolve('demo-snapshot')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const db = new DatabaseSync(join(work, 'amber-jobs.db'))
const target = join(out, 'amber-jobs.db').split('\\').join('/')
db.exec(`VACUUM INTO '${target}'`)
db.close()
cpSync(join(work, 'sample-project'), join(out, 'sample-project'), { recursive: true })
console.log('saved', out)
