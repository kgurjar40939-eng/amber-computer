# Devpost answer sheet (copy and paste, field by field)

The fields below follow the Devpost form in order.

---

## Step 1: General info

**Project name** (60 characters max)

```
Amber Computer
```

**Elevator pitch** (200 characters max)

```
A general-purpose AI agent for construction teams: give it a job in plain English and it plans, uses project records and specialists, asks before anything irreversible, and cites every source.
```

## Step 2: Invite teammates

Already done: Shlok Malik is on the team.

## Step 3: Project details

**About the project** (Markdown)

```markdown
## Inspiration
Project engineers spend their days chasing vendors, checking submittals against specs, receiving deliveries and keeping the schedule honest, switching between email, spreadsheets, PDFs and site photos. We wanted one agent you can hand any of those jobs to, the way you would hand them to a colleague, and trust because it shows its work.

## What it does
Amber Computer is a general-purpose agent for construction projects. You type (or dictate) a job, attach files, and choose **Plan first** or **Start**. It ships with a fictional test project and eight example jobs, so judges can try everything at once (see `docs/TRY-IT.md`):

- **Live monitor**: Start streams a simulated dataset of 20,000 site deliveries and checks each one against its purchase order as it arrives (unknown PO, wrong item or vendor, over-delivery, duplicate delivery note, very late), with the reason and source for every flag; Stop pauses it. Flags go to the audit log and the Overview, and agree with the dataset's planted labels on every row. **Check your own file** does the same for an uploaded CSV of deliveries: it recognises the columns by name, checks every row (plus missing values, bad quantities or dates, copied rows, unusual quantities) and saves the flagged rows as CSV.
- **Load demo data**: one click fills every screen with a recorded real run (the four demo jobs finished over five simulated days, the emails sent, memory and the audit trail).
- **Works like a chat**: jobs on the left (new, search, delete), each job a conversation, answers to Amber's questions typed in the same box; any job can be exported as a Markdown report or JSON, and one click resets the sample project to day 1.
- **Plans first** and shows the plan; every step names the tool or specialist that handles it.
- **Works from the project's own records**: submittal log, purchase orders, schedule, past lead times, vendors, the mailbox, Word and PDF specs, and site photos.
- **Calls specialists only when a step needs one**: `schedule_risk` and `lead_time` (plain code), `spec_check` (AI, every quote verified in code) and `delivery_check` (photo vs PO).
- **Runs over several simulated days**: chases each vendor once, waits, wakes when they reply, updates the log, and copes with a late reply, a slipped date, a missing attachment and a server outage.
- **Asks a human before anything irreversible**: emails and orders wait on an Approvals screen (approve, reject or request changes) and run at most once, even after a crash or restart.
- **Catches disagreements**: a vendor email contradicting its own submittal, or a PO promise that past deliveries call unrealistic, becomes a conflict for a human.
- **Returns JSON with a source for every finding** (file, location, exact quote) and a confidence score. Code checks every quote; unverifiable findings go to a human. Unknown tags, POs, companies and emails are flagged.
- **Remembers across jobs, with sources**, e.g. how fast each vendor replied.
- **Is secure by design**: a policy layer for every tool call, prompt-injection flagging, a tamper-evident audit log, path and attachment checks, secrets redacted.
- **Runs as an MCP server**, so Kaya's Amber can hand it jobs directly.
- **Handles jobs it was never built for**: "Which purchase orders will arrive after the schedule needs them?" uses the same agent and tools, plus memory from earlier jobs.

## How we built it
TypeScript throughout. The agent core is plain Node (no Electron), shared by the Electron + React desktop app, the MCP server (official TypeScript SDK, stdio) and the tests. It keeps its own SQLite database (`node:sqlite`): jobs, actions, approvals, project memory and an audit log, with every step saved in one transaction so it resumes after a restart. Models: Google Gemini (`gemini-3.5-flash-lite`, tool calling and image input) with Groq (`openai/gpt-oss-120b`) as fallback, paced under the free tier. Documents are read with our own reader (Word, PDF via pdf.js, Excel, CSV) with real page, section and row locations. All sample data is fictional and made by us; it ships as an Excel workbook with an answer key of 21 planted problems (`docs/DATASET.md`), so every answer can be checked. 151 automated tests use a scripted fake model; `npm run demo:check` runs four real jobs end to end (54 model calls, about 4.5 minutes, Rs 0 on the free tier, about $0.18 on a paid key).

## Challenges we ran into
- **Free-tier limits**: we measured Gemini's 15 requests a minute and Groq's 8,000 tokens a minute, then paced calls and shortened older context instead of failing.
- **Small models paraphrase quotes**: we accept near-verbatim quotes, but every number must match exactly, so "65 kA" never passes for "50 kA".
- **Staying on track over many days**: every wake-up includes the job's own saved record (plan, emails sent, log edits, what it waits for).
- **Judgment in code, not only in the prompt**: a missing attachment cannot mark a submittal received; plan-only jobs cannot change anything until a person approves the plan.

## Accomplishments that we're proud of
One agent, four kinds of job. The restart test: stop the app mid-job, start it again, and it carries on with no repeated step and no second email. And a clear trail a project manager can follow: plan, live log, approvals, conflicts, sources, audit.

## What we learned
Grounding, approvals and an audit trail matter more than a bigger model, and checks written in code are more reliable than instructions in a prompt.

## What's next for Amber Computer
Real mailboxes, document stores and schedules through MCP; editing a draft email inside the approval card; vendor reliability tracked across many jobs; more specialists (RFIs, change orders, inspections); a signed installer.
```

**Built with** (type each and press Enter)

```
typescript, node.js, electron, react, sqlite, gemini, groq, model-context-protocol, pdf.js, zod, vitest, playwright
```

**"Try it out" links**

```
https://github.com/kgurjar40939-eng/amber-computer
https://github.com/kgurjar40939-eng/amber-computer/releases/tag/v0.1.0
https://github.com/kgurjar40939-eng/amber-computer/blob/main/docs/DATASET.md
```

**Image gallery**: upload the 14 PNG files from the `docs/screenshots` folder (3:2, under 400 KB each).

**Video demo link**: your own recording on YouTube (Visibility: **Public** or **Unlisted**); paste the YouTube link here.

## Step 4: Additional info

**Upload a File**: `amber-computer-submission.zip` (under 35 MB: the source code, the setup guide PDF, the screenshots and the measured run results). The 129 MB installer is too big for this field and is on the GitHub release instead.

**Code repository**

```
https://github.com/kgurjar40939-eng/amber-computer
```

**Track**: choose **Track 01** (Amber General Intelligence / Amber Computer).

**Challenge**

```
1.1, 1.2, 1.3
```

**Division**: choose **Students**.

**Team affiliations**

```
Kartik Gurjar: Prestige Institute of Management and Research, Gwalior. Shlok Malik: Prestige Institute of Management and Research, Gwalior.
```

## Step 5: Submit

Tick "I, and all of my team members, have read and agree…" and click **Submit project**. You can still edit until the deadline.
