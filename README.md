# Amber Computer

**A general-purpose agent for construction project teams.** You hand Amber a job in plain English, the way you'd hand it to a colleague: "Chase every submittal more than a week late and tell me which ones put the schedule at risk". Amber:

- plans the steps;
- pulls what it needs from the project's records, mailbox, documents, photos and schedule;
- calls a specialist only when a step needs one;
- asks a human before anything it can't undo;
- carries the job through over several simulated days.

Every answer comes back as JSON, with the file, location and exact quote it came from and a confidence score.

It's built for a **project engineer or project manager**: the person who chases vendors, checks submittals against the spec, receives deliveries and keeps the schedule honest.

- **Hackathon:** Kaya AI, Track 01, Amber General Intelligence ("Amber Computer"), challenges 1.1, 1.2 and 1.3, **Students** division
- **Team:** Kartik Gurjar and Shlok Malik (assistant developer), both at Prestige Institute of Management and Research, Gwalior
- **Download:** the Windows installer and the setup guide are on the [Releases page](../../releases) (`Amber-Computer-Setup-0.1.0.exe`, `Amber-Computer-Setup-Guide.pdf`)
- **Test dataset:** [docs/DATASET.md](docs/DATASET.md): the simulated project data as one Excel workbook, plus an **answer key** of 21 planted problems so every answer can be checked
- **Try it with the sample data:** [docs/TRY-IT.md](docs/TRY-IT.md): what is in the test project, eight example jobs, and what each one should show
- **Demo video plan:** [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) · **Devpost text:** [docs/SUBMISSION.md](docs/SUBMISSION.md) · **Audit:** [docs/AUDIT.md](docs/AUDIT.md)

## The app

| Screen | What you do there |
|---|---|
| **Command Center** (home) | Laid out like a chat: your jobs on the left (**New job**, search, delete), the selected job as a conversation in the middle (your request, then Amber's plan, approvals, conflicts, memory, final report and the action log), and a message box at the bottom. Type or dictate a job and press Enter, drag files onto the box, pick **Plan first** (Amber plans with read-only tools and waits for **Approve plan and run**) or **Start**, and answer Amber's questions from the same box. Options: priority, deadline, report style, "also ask me before changing records". **Export report** (Markdown) or **JSON** saves a job; **Delete** removes it. Eight example jobs run on the sample project. **Next day** moves the project's simulated calendar. **Sample data** opens the dataset folder; **Load demo data** fills every screen with a recorded real run (the four demo jobs finished over five simulated days, the emails sent, memory and the audit log); **Reset sample data** starts again from day 1 |
| **Live monitor** | **Start** streams a simulated dataset of 20,000 site deliveries (120 purchase orders, 12 vendors) and checks each one as it arrives, in plain code: unknown PO, item not on the PO, wrong vendor, more than ordered, duplicate delivery note, very late. Each flag shows the reason and its source; flags also go to Audit and Activity and the Overview. About 7% of the rows have a planted problem, and the screen shows how often the flags agree with those labels (100% in the tests). **Stop** pauses it; Slow, Normal or Fast; Restart from the first delivery. **Check your own file**: upload a CSV of deliveries (any column names Amber can recognise, such as PO No., Material, Qty, Supplier, DN No., Delivery Date) and every row is checked the same way, plus missing values, bad quantities or dates, copied rows and unusual quantities; save the flagged rows as CSV. **Check the sample file** tries it on a messy file with problems planted in it |
| **Overview** | Active jobs, approvals waiting, overdue submittals and late deliveries. Each number is computed from the records and shows its source and the items behind it. A getting-started checklist ticks itself from real state |
| **Approvals** | Every email or order Amber has prepared, across jobs, exactly as it would be sent: **Approve**, **Reject**, or **Request changes** (the agent gets your note and may propose a corrected version once) |
| **Audit and Activity** | Every governance event, searchable, with a tamper check over the whole record |
| **Chat** and **Chats** | Ask quick questions or about your own documents and photos (it uses the same Gemini or Groq key as Command Center). **Chats** lists every conversation: search, pin, rename, export, delete one or delete all. A bin icon also appears when you hover a chat in **Recents** |
| **Files, Settings, About** | Read and summarise files; AI keys and models, voice dictation, light or dark theme; version and checks |

### Screenshots

Taken from a real run with the real model (`node scripts/record-demo.mjs`); all fourteen are in [docs/screenshots](docs/screenshots).

| | |
|---|---|
| ![Command Center: start a job like a chat](docs/screenshots/01-new-job.png) Command Center: eight example jobs | ![An email waiting for approval on the job](docs/screenshots/04-approval-on-job.png) An email waits for approval |
| ![Approvals screen](docs/screenshots/05-approvals-screen.png) Approvals | ![Job 1 final report after five simulated days](docs/screenshots/06-report-job1.png) Job 1 report, day 5 |
| ![Job 2: a vendor email contradicts its submittal](docs/screenshots/08-conflict-job2.png) Job 2: conflict for a human | ![Job 3: delivery note photo vs PO](docs/screenshots/09-photo-job3.png) Job 3: photo vs PO |
| ![Job 4: POs late for the schedule](docs/screenshots/10-report-job4.png) Job 4: never built for it | ![Audit and Activity](docs/screenshots/11-audit.png) Audit and Activity |
| ![Live monitor: simulated site deliveries checked as they arrive](docs/screenshots/13-live-monitor.png) Live monitor: Start and Stop | ![Check your own file: every row of an uploaded CSV checked](docs/screenshots/14-check-your-own-file.png) Check your own file |

---

## What it does, in one run

The four demo jobs below run end to end with the real model (`npm run demo:check`). The full log is in [docs/demo-check-output.txt](docs/demo-check-output.txt) and the numbers are in [docs/demo-check-results.json](docs/demo-check-results.json).

1. **"Chase every submittal more than a week late, update the log as vendors reply, and tell me which ones put the schedule at risk."**
   - Finds the four late submittals and asks approval for four emails (one per vendor). Over simulated days 2–5 it:
     - survives a file-server outage (retried once);
     - reads late replies and updates the log;
     - notices a slipped delivery date;
     - doesn't mark a submittal "received" when the vendor's email claims an attachment that isn't there (code also refuses that update).
   - Reports CH-01 and GEN-01 as high schedule risk, with what to do about each.
   - The script stops the agent in the middle of day 3 and starts it again: it carries on with **no repeated step and no second email**.
2. **"Check whether the switchgear submittal from the vendor meets our spec and tell me what's missing."**
   - Reads the Word spec and the vendor's PDF clause by clause.
   - Finds the 50 kA vs 65 kA deviation and the missing witnessed factory test.
   - Catches that the vendor's later email (tinned copper busbars) **contradicts its own submittal** (aluminium). That goes to a human as a conflict, not a finding.
3. **"Here's a photo of today's delivery note. Check it against the PO and tell me what to do."** Reads the photo and compares every line with PO-4506. CT-02 is 2 short; the finding cites both the photo and the PO row.
4. **A job it was never prepared for: "Which purchase orders will arrive after the schedule needs them, and what should we do about each?"**
   - Same agent, same tools, plus job 1's memory (how fast each vendor replied).
   - Lists the late POs with actions.
   - Flags that Tessel's promise for TX-01 is faster than any past delivery, so the PO says on time but history says late. That's a conflict for a human.

## How it works

```
 Project manager                                      Kaya's "Amber" (or any MCP client)
 Jobs screen (Electron + React)                       MCP over stdio: src/mcp/server.ts
        │ IPC: src/main/jobs.ts                                 │
        └───────────────────────────┬───────────────────────────┘
                                    ▼
                  Agent core: src/agent/ (plain TypeScript, no Electron)
   ┌────────────────────────────────────────────────────────────────────────────┐
   │ Planner loop (loop.ts): ask the model → run each tool call → save the step │
   │   model: Gemini (paced to the free limit), Groq as fallback (toolChat.ts)  │
   │   tools by risk: read │ reversible (old value saved) │ irreversible        │
   │                       │                              │ → human approval,   │
   │                       │                              │   runs once         │
   │   specialists: schedule_risk · lead_time · delivery_check (code) ·         │
   │                spec_check (AI, quotes checked in code)                     │
   │   truth checks (truth.ts) → final report JSON                              │
   └────────────────────────────────────────────────────────────────────────────┘
          │ SQLite (node:sqlite): jobs · actions · approvals · project_memory
          │ sample-project/: CSV records · Word/PDF specs · photos · inbox/outbox
          │                  events (simulated days) · clock
```

**Planner loop.**
- The agent sets a plan first; the screen shows each step and who handles it.
- Each step, it asks the model and runs every tool call. The job, its conversation and the action-log entry are saved **in one transaction per step**.
- A job stops when it finishes, has to wait, or reaches 30 steps in one run.
- When the app or the MCP server starts, any job left "running" continues from its saved conversation. A tool call that already has a saved result is never run again.

**Tools by risk** (`src/agent/tools/`):

| Risk | Tools | What happens |
|---|---|---|
| read | `list_files`, `read_document`, `search_documents`, `query_csv`, `read_inbox`, `read_photo`, `find_item`, `recall`, `get_today` | Run on their own. A transient failure is retried once and logged as `retry` |
| reversible | `update_submittal_log`, `save_draft_email`, `remember` | Run on their own and save the old value so they can be undone |
| irreversible | `send_email` (writes to `outbox/`), `place_order` | Create an approval, and the job waits. Once approved, the action runs **exactly once**, guarded by an idempotency key (job + tool + recipient or item) and a UNIQUE column in SQLite |
| control | `set_plan`, `update_plan`, `call_specialist`, `ask_human`, `wait_for`, `finish` | Steer the job |

**Specialists** (`src/agent/specialists/registry.ts`). Each takes JSON in and gives JSON out, with sources and a confidence score. Every call is logged as kind `specialist`, together with how its output was checked.

| Specialist | Kind | Input | Output |
|---|---|---|---|
| `schedule_risk` | plain code | `item_tags` | Per item: PO promise, activity and need date (linked with `find_item`), float, days late, risk, lead-time range, confidence, CSV rows used |
| `lead_time` | plain code | `item_type`, optional `vendor`, `item_tag`, `order_date` | A range (earliest, likely, latest) from past orders, how many orders it's based on, lower confidence when there are few. A promise faster than any past order becomes a conflict |
| `spec_check` | AI | `spec`, `documents`, optional `clauses` | Each clause marked complies, deviates or missing, with quotes and locations on both sides. Code checks every quote and also checks the vendor's later emails about the same item. Documents that disagree on a clause become a conflict |
| `delivery_check` | plain code | `po_number`, `read_photo_action_id` | Matched, short, extra and unreadable lines, with the photo line and the PO row as sources |

**Approvals.** Irreversible actions appear on the Jobs screen (and in `get_job`) showing exactly what will be sent, with Approve and Reject buttons. A rejected action is never retried.

**Simulated days.** `advanceDay()` (the **Next day** button, or the MCP `advance_day` tool):
- moves `clock.json` forward a day;
- applies that day's events: new emails, a changed date, a one-time tool failure;
- wakes the jobs that were waiting.

A woken job gets its own saved record: its plan, the emails it sent, its log edits and what it was waiting for. So it never chases the same vendor twice.

**Project memory.** Facts that matter for later jobs, each with a source (file and location, or job and action). A fact without a source is refused.
- The agent saves facts with `remember`.
- When a job finishes, code also records how many days each vendor it emailed took to reply.

At the start of each job the relevant facts are given to the model, marked as "from memory". The report lists `memory_used` and `memory_added`.

**Reading documents.** The document reader lives in [`src/shared/documentReader.ts`](src/shared/documentReader.ts) and runs both in the window and in plain Node: Word (by section), PDF (by page, via pdf.js), Excel (sheet and rows), CSV (rows) and text (lines). Emails show as messages. Passage search uses BM25 ranking. Photos are read by the vision model (`read_photo`); anything unreadable is marked unreadable, never guessed.

**Record linking.** The schedule names items its own way ("Standby diesel genset" for GEN-01). `find_item` links them by tag, exact id, or name. Names are compared word by word after mapping common construction synonyms (genset = generator, switchboard = switchgear, busway = busduct). Every match says how it was found, and a weak match is labelled "possible".

**Truth checks, in code** ([`src/agent/truth.ts`](src/agent/truth.ts)):
- **Quotes must be real.** Every finding needs sources `{file, location, quote}`, and code checks the quote is in that file's extracted text. It must be exact, or near-verbatim with every number exactly the same.
- **Photo findings** must point to the photo and the `read_photo` action that saw the quote.
- **Unverifiable findings are removed** and handed to a human.
- **Names must exist.** Item tags, PO numbers, company names and email addresses in the report must exist in the project data, or they're flagged.
- **Confidence goes down** for a failed check, a near-verbatim quote, or a cited email whose attachment is missing. Below 0.7, a human is asked.
- **Conflicts go to a human.** Every conflict between sources or specialists becomes a question in `needs_human`.

**Final report JSON:** `job_id, goal, status, summary, findings [{statement, sources, confidence}], actions_taken, specialists_used [{name, step, checked_how}], memory_used, memory_added, at_risk_items, needs_human [{question, why}], conflicts, flags, usage {model, calls, input_tokens, output_tokens, seconds}`.

**The trail.** Every model call, tool call, specialist call, approval, retry and error is a row in `actions`, with time, simulated day, input, output, sources and status. The Jobs screen shows the log live.

**Governance and reliability** (`src/agent/policy.ts`, `audit.ts`, `schema.ts`, `db.ts`):
- **One policy decides every tool call:** allowed, needs a human's approval, or refused. Refused tools are never offered to the model. A policy can make Amber stricter (for example, approval for reversible edits too), never weaker: irreversible actions always need a human.
- **Arguments are checked first.** Every tool call is checked against the tool's schema before anything runs.
- **Audit log.** Jobs started, approvals asked and decided, external actions, refused tools, flagged content, human answers and simulated days go into an audit log. Each event carries the hash of the one before, so editing an old row is detected (`get_audit`).
- **Task leases.** A job is run by one process at a time; if that process crashes, another takes over when the lease ends (5 minutes).
- **Safe upgrades.** The jobs database has versioned migrations, and an existing database is backed up before it is upgraded.

**Security** ([`src/agent/security.ts`](src/agent/security.ts), full audit in [docs/AUDIT.md](docs/AUDIT.md)):
- **Untrusted content stays data.** Documents, emails and photos are data, never instructions. Text in them that tries to instruct the AI is flagged in the log, and every approval in that job starts with a warning.
- **Sending and ordering are limited** to contacts in `vendors.csv`, always after a human's approval, and each happens at most once.
- **Files stay in the project.** Tools can't reach outside the project folder, even through links.
- **Attachments** must be documents or photos, and can't come from system or credential folders.
- **Keys are kept out of logs** and saved records, and are stored encrypted when saved in Settings.

## Setup

You need Windows 10/11 and **Node.js 22.13 or newer**, which has the built-in `node:sqlite`. We developed and tested on Node 26.13 and Windows 11.

```powershell
git clone https://github.com/<you>/amber-computer.git
cd amber-computer
npm install
```

**Free API keys** (no card needed):

1. **Google Gemini:** go to <https://aistudio.google.com/apikey>, sign in, click **Create API key**, and copy it.
2. **Groq** (fallback): go to <https://console.groq.com/keys>, sign in, click **Create API Key**, and copy it (it's shown once).
3. Copy `.env.example` to `.env` and paste the keys after the `=` signs. `.env` is in `.gitignore`, so it's never committed. The desktop app uses keys saved in Settings › AI models first, and falls back to `.env`.

```powershell
copy .env.example .env
notepad .env
```

**Run it:**

| Command | What it does |
|---|---|
| `npm run dev` | Starts the desktop app. Jobs is the home screen |
| `npm run mcp` | Starts the MCP server on stdio (reads `.env`) |
| `npm run demo:check` | Resets the sample and runs the four demo jobs with the real model, printing log, report, model, calls, tokens and seconds |
| `npm run reset-sample` | Puts `sample-project/` back to day 1 and deletes `./amber-jobs.db` |
| `npm run make-sample` | Rebuilds the whole sample project, including the Word spec, the PDFs and the photo |
| `npm run dist` | Builds the Windows installer in `dist/` |
| `npm run make-guide` | Writes the setup guide PDF in `docs/` |
| `node scripts/record-demo.mjs <folder>` | Records a captioned demo video and 3:2 screenshots of the app with the real model |
| `npm test` / `npm run typecheck` | 158 unit tests (fake model, no network) and the TypeScript check |

**MCP client config.** Replace the folder with yours. It uses `node` and the project's own `tsx`, so it works without `npx`:

```json
{
  "mcpServers": {
    "amber-computer": {
      "command": "node",
      "args": [
        "C:/Users/HP/Projects/amber-computer/node_modules/tsx/dist/cli.mjs",
        "C:/Users/HP/Projects/amber-computer/src/mcp/server.ts"
      ]
    }
  }
}
```

**MCP tools.** Every result is JSON.
- `start_job(goal, attachments?, mode?, priority?, deadline?, output?, approve_record_changes?, wait_seconds?)`: mode "plan" makes a plan and waits for `approve_plan`
- `get_job(job_id, wait_seconds?)`: status, plan, pending approvals, action log and report
- `list_jobs()`
- `approve_action(approval_id, approve, wait_seconds?)`
- `approve_plan(job_id, note?)`: lets a plan-only job carry out its plan
- `answer_question(job_id, answer)`: for a job waiting on a human
- `advance_day(wait_seconds?)`
- `list_specialists()`
- `get_memory()`
- `get_audit(job_id?)`: the audit log and whether its hash chain is intact
- `export_job(job_id, format?)`: the job as a Markdown report ("md") or JSON
- `delete_job(job_id)`: deletes a job (not while it is working); the audit log records it

The server stores jobs in `./amber-jobs.db`, or the path in `AMBER_DB`. Use `AMBER_PROJECT` to point it at another project folder.

Try it with the MCP Inspector in CLI mode:

```powershell
npx @modelcontextprotocol/inspector --cli node node_modules/tsx/dist/cli.mjs src/mcp/server.ts --method tools/list
npx @modelcontextprotocol/inspector --cli node node_modules/tsx/dist/cli.mjs src/mcp/server.ts --method tools/call --tool-name start_job --tool-arg "goal=Here's a photo of today's delivery note (photos/DN-7781 delivery note PO-4506.png). Check it against the PO and tell me what to do." --tool-arg wait_seconds=50
```

## Models, cost and speed

| Role | Model | Why |
|---|---|---|
| Main model (`AMBER_MODEL`) | `gemini-3.5-flash-lite` (Google AI Studio, free tier) | Listed by a free key, reads images, calls tools; about 1–5 s per step in our runs (`gemini-3.5-flash` took 6–50 s) |
| Fallback (`AMBER_FALLBACK_MODEL`) | `openai/gpt-oss-120b` (Groq, free tier) | Tool calling. Used on Gemini outages; requests are trimmed to Groq's free 8,000 tokens a minute. It can't read photos, so photo steps stay on Gemini |

Measured in the final `npm run demo:check` run (December 2026, free keys):

| Job | Calls | Input tokens | Output tokens | Model time | Wall time | Paid-key cost |
|---|---|---|---|---|---|---|
| 1. Chase late submittals (days 1–5, restart mid-job) | 22 | 263,839 | 3,979 | 95 s | 123 s | $0.089 |
| 2. Switchgear submittal vs spec | 18 | 104,123 | 8,763 | 47 s | 71 s | $0.053 |
| 3. Delivery-note photo vs PO | 6 | 28,527 | 1,494 | 14.5 s | 15 s | $0.012 |
| 4. POs late for the schedule (never-built-for job) | 8 | 56,330 | 2,487 | 27.5 s | 54 s | $0.023 |
| **All four** | **54** | **452,819** | **16,723** | **184.0 s** | **263 s** | **$0.18** |

"Calls" counts every model call, including those inside `read_photo` and `spec_check`. "Model time" is time spent waiting for answers; "wall time" also includes running the tools and pacing under the free limit.

- **Cost on the free tier: Rs 0.** Gemini's free tier allows 15 requests a minute per model, so Amber paces its calls. A waiting step is pacing, not work.
- **On a paid Gemini key:** Google lists `gemini-3.5-flash-lite` at **$0.30 per million input tokens and $2.50 per million output tokens**. At those prices the four demo jobs together would cost about **$0.18**, and job 1 (five simulated days) about $0.09.
- Most input tokens are the tool definitions and the job's saved conversation, which are re-sent at every step.
- The Groq fallback wasn't needed in the measured run; for its paid price see groq.com.

## Sample data

Everything in [`sample-project/`](sample-project/README.md) is **fictional and made by us**. "Project Alpha" is a made-up 20 MW data centre, every company and person is invented, emails use `example.com`, and equipment uses internal tags (SWGR-01) instead of real model numbers. No client or confidential data is used.

The data is written by hand in [`scripts/sample/data.mjs`](scripts/sample/data.mjs):

- Plain Node writes the CSVs, emails and day events.
- The `docx` package makes the Word spec.
- Electron prints the PDFs and renders the delivery-note photo from an HTML template.

The sample README explains each file and what happens on each simulated day.

## Limits

- **Simulated world only.** The mailbox, outbox, calendar and events are files in `sample-project/`. No real email is ever sent.
- **One project at a time** (`AMBER_PROJECT` picks it), with a small model. With a small model the agent sometimes paraphrases; the truth checks catch that, but it can mean more questions for a human than a stronger model would ask.
- **Free-tier pacing** makes long jobs take a few minutes.
- **Reading:**
  - Photos are read by the vision model; it says when something is unreadable, but it can still misread.
  - Scanned PDFs without a text layer can't be read (pdf.js reads text only).
- **Older code kept in the project:**
  - Screens that are hidden from the navigation (notes, Hermes, automation, projects, memory) are still in the code.
  - The Playwright end-to-end tests in `e2e/` were written before the Jobs screen and haven't been updated for it.

## What we'd build next

- Connect real mailboxes, document stores and schedules through MCP instead of files.
- Let a person edit a drafted email inside the approval card before approving it.
- Track vendor reliability over many jobs in memory, and use it in lead-time ranges.
- Add more specialists (RFIs, change orders, inspection checklists), each with checks in code.
- Make a signed installer that ships the sample project.

## Credits and licence

Created for the Kaya AI Hackathon by Kartik Gurjar, with Shlok Malik as assistant developer. Open-source components keep their own licences (`resources/THIRD_PARTY_NOTICES.txt`). See [LICENSE](LICENSE).
