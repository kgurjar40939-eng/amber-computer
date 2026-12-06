// Writes docs/Amber-Computer-Setup-Guide.pdf: how to install, set up and use Amber Computer.
// Run with: npm run make-guide (Electron prints the HTML below to PDF).
import { writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow } from 'electron'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font: 10.5pt/1.5 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; }
  .page { padding: 16mm 18mm; }
  h1 { font-size: 22pt; margin: 0 0 2mm; color: #8a5208; } h2 { font-size: 13.5pt; margin: 7mm 0 2mm; border-bottom: 1px solid #e1e5ea; padding-bottom: 1mm; }
  h3 { font-size: 11pt; margin: 4mm 0 1mm; } p, li { margin: 0 0 1.5mm; } ol, ul { margin: 0 0 2mm 5mm; padding-left: 4mm; }
  code, pre { font: 9pt Consolas, monospace; background: #f3f4f6; border-radius: 3px; } code { padding: 0 2px; }
  pre { padding: 3mm; white-space: pre-wrap; margin: 1mm 0 3mm; }
  .lead { color: #475569; font-size: 11pt; } .box { border: 1px solid #d9a55c; background: #fdf6ea; border-radius: 4px; padding: 3mm 4mm; margin: 3mm 0; }
  table { border-collapse: collapse; width: 100%; margin: 2mm 0 3mm; } td, th { border: 1px solid #e1e5ea; padding: 1.5mm 2.5mm; text-align: left; vertical-align: top; } th { background: #f8f9fb; }
  .break { page-break-before: always; }
</style></head><body><div class="page">
<h1>Amber Computer: setup guide</h1>
<p class="lead">A general-purpose AI agent for construction project teams. You tell it a job in plain English; it plans, works through the project's records, documents, photos and mailbox, asks you before anything that cannot be undone, and shows the source of every answer. Created for the Kaya AI Hackathon (Track 01) by Kartik Gurjar, with Shlok Malik as assistant developer. Version 0.1.0.</p>

<h2>1. Install the app (Windows 10 or 11)</h2>
<ol>
  <li>Download <b>Amber-Computer-Setup-0.1.0.exe</b> from the project's GitHub page, under <b>Releases</b>.</li>
  <li>Double-click it. Windows may show "Windows protected your PC" because the installer is not code-signed: click <b>More info</b>, then <b>Run anyway</b>.</li>
  <li>Choose the install folder (the default is fine) and click <b>Install</b>. It installs for your Windows user only and needs no administrator rights.</li>
  <li>Start <b>Amber Computer</b> from the Start menu or the desktop shortcut.</li>
</ol>

<h2>2. Get two free AI keys (about 5 minutes)</h2>
<h3>Google Gemini (main model)</h3>
<ol><li>Open <b>aistudio.google.com/apikey</b> and sign in with a Google account.</li><li>Click <b>Create API key</b>, choose a project (the default is fine) and copy the key.</li></ol>
<h3>Groq (backup model)</h3>
<ol><li>Open <b>console.groq.com/keys</b> and sign in.</li><li>Click <b>Create API Key</b>, give it a name, click <b>Submit</b> and copy the key (it is shown only once).</li></ol>
<p>Both keys are free. Never share them or paste them into chats or documents.</p>

<h2>3. Add the keys to Amber</h2>
<ol>
  <li>In Amber, click <b>Settings</b> (bottom left), then <b>AI models</b>.</li>
  <li>Under <b>Services</b>, click <b>Google Gemini</b>, paste the key into <b>Paste your API key</b> and click <b>Save key</b>.</li>
  <li>Do the same for <b>Groq</b>.</li>
</ol>
<p>Keys are stored encrypted by Windows on this PC. The <b>Overview</b> screen ticks "Add a free Gemini or Groq key" when a key is found.</p>

<h2>4. Your first jobs</h2>
<p>Amber comes with a fictional test project, "Project Alpha" (a data centre under construction), so everything works straight away. Command Center works like a chat: your jobs on the left, the selected job in the middle, the message box at the bottom.</p>
<ol>
  <li>Open <b>Command Center</b>. Click an example card, e.g. <b>Check a delivery note photo</b>, then <b>Start</b> (or press Enter). In about 15 seconds you see the plan, the final report with sources and confidence, and the action log.</li>
  <li>Click <b>Chase late submittals</b>, then <b>Start</b>. Amber prepares one email per late vendor and stops: approve them on the job, or on the <b>Approvals</b> screen.</li>
  <li>Press <b>Next day</b> (top right) to move the project's simulated calendar. Vendors reply, a delivery date slips, and the job wakes up, updates the log and finally reports which items put the schedule at risk.</li>
  <li>Click <b>New job</b> (top left) and try the other example cards: everything on GEN-01, what the chiller spec requires, transformer lead time, what vendors have said.</li>
  <li>Try <b>Plan first</b> instead of Start: Amber makes a plan using read-only tools and waits for <b>Approve plan and run</b>.</li>
  <li>At the top of a job: <b>Export report</b> saves a Markdown report, <b>JSON</b> saves everything, <b>Delete</b> removes the job. When Amber asks a question, answer it in the message box.</li>
  <li>Use the options button (sliders icon) for priority, deadline, report style and "also ask me before changing records". Drag files (PDF, Word, Excel, CSV, photos) onto the box to attach them.</li>
</ol>

<div class="break"></div>
<h2>5. What each screen is for</h2>
<table>
  <tr><th>Screen</th><th>Use it to</th></tr>
  <tr><td>Command Center</td><td>Give jobs, follow the plan and the live action log, answer questions, read reports (readable or JSON, with Copy)</td></tr>
  <tr><td>Overview</td><td>See active jobs, approvals waiting, overdue submittals and late deliveries; every number shows its source</td></tr>
  <tr><td>Live monitor</td><td>Start streams 20,000 simulated site deliveries and checks each against its purchase order as it arrives; flagged ones show the reason and source. Stop pauses it. Check your own file: upload a CSV of deliveries (or check the sample file) and every row is checked; save the flagged rows as CSV</td></tr>
  <tr><td>Approvals</td><td>Approve, reject or request changes to emails and orders before anything is sent</td></tr>
  <tr><td>Audit and Activity</td><td>Search everything that happened; the record is checked for tampering</td></tr>
  <tr><td>Chat, Chats</td><td>Ask quick questions or about your own documents and photos. Chats lists every conversation: search, rename, export or delete (also the bin icon next to a chat in Recents)</td></tr>
  <tr><td>Files</td><td>Read and summarise files</td></tr>
  <tr><td>Settings</td><td>AI keys and models, voice dictation (download the voice engine under Voice), light or dark theme</td></tr>
</table>

<h2>6. Start the demo again from day 1</h2>
<p>To see every screen full of results at once, click <b>Load demo data</b> (bottom left of Command Center): it loads a recorded real run with the four demo jobs finished, the emails sent, memory and the audit log.</p>
<p>In Command Center, click <b>Reset sample data</b> (bottom left) and confirm. Every job is deleted and the sample project goes back to day 1. The full list of things to try with the sample data is in <b>docs/TRY-IT.md</b> on the project's GitHub page. <b>Sample data</b> (next to it) opens the dataset folder; the whole dataset with an answer key of every planted problem is in <b>docs/DATASET.md</b> and the Excel workbook <b>Project-Alpha-sample-data.xlsx</b> on the Releases page.</p>

<h2>7. For developers: run from source</h2>
<p>Needs Node.js 22.13 or newer (tested on Node 26 and Windows 11) and Git.</p>
<pre>git clone https://github.com/&lt;owner&gt;/amber-computer.git
cd amber-computer
npm install
copy .env.example .env      (then put your two keys in .env with Notepad)
npm run dev                 (the desktop app)
npm test                    (158 tests, no network)
npm run demo:check          (four real jobs end to end)
npm run reset-sample        (sample project back to day 1)</pre>

<h2>8. Connect another agent through MCP</h2>
<p><code>npm run mcp</code> starts Amber as an MCP server (stdio). Client configuration (change the folder):</p>
<pre>{ "mcpServers": { "amber-computer": { "command": "node",
  "args": ["C:/path/to/amber-computer/node_modules/tsx/dist/cli.mjs",
           "C:/path/to/amber-computer/src/mcp/server.ts"] } } }</pre>
<p>Tools: start_job, get_job, list_jobs, approve_action, approve_plan, answer_question, advance_day, list_specialists, get_memory, get_audit, export_job, delete_job. Every result is JSON.</p>

<h2>9. If something goes wrong</h2>
<table>
  <tr><th>You see</th><th>Do this</th></tr>
  <tr><td>"The AI model could not be reached… No API key"</td><td>Add a Gemini or Groq key (section 3), then answer the job's question with anything to retry</td></tr>
  <tr><td>A step pauses for up to a minute</td><td>Normal on the free plan: Gemini allows 15 requests a minute, and Amber waits instead of failing</td></tr>
  <tr><td>"Windows protected your PC"</td><td>More info, then Run anyway (the installer is not code-signed)</td></tr>
  <tr><td>The microphone button says to download the voice engine</td><td>Settings, Voice, download it once</td></tr>
  <tr><td>A file is refused</td><td>Only documents and photos up to 50 MB can be attached, and not from system or credential folders</td></tr>
</table>

<div class="box"><b>Data.</b> The sample project "Project Alpha" is fictional and made by the team: all companies, people and emails (example.com) are invented. Emails and orders are simulated as files; nothing is really sent. Job documents and photos are sent to Google Gemini (and Groq as backup) to be read.</div>
</div></body></html>`

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, offscreen: true } })
  await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  const pdf = await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true })
  await writeFile(join(root, 'docs', 'Amber-Computer-Setup-Guide.pdf'), pdf)
  console.log('Wrote docs/Amber-Computer-Setup-Guide.pdf')
  app.quit()
})
