# Devpost submission text (ready to paste)

**Track:** 01, Amber General Intelligence (Amber Computer)
**Challenges:** 1.1, 1.2 and 1.3
**Division:** Students
**Team:** Kartik Gurjar (Prestige Institute of Management and Research, Gwalior) and Shlok Malik (assistant developer)

## Project name

Amber Computer

## Tagline

Hand it a construction job in plain English. It plans, checks the documents, asks before anything it can't undo, and shows you where every answer came from.

## What it does

Amber Computer is a general-purpose agent for a project engineer or project manager on a construction site. You give it a job the way you'd give it to a colleague: "Chase every submittal more than a week late and tell me which ones put the schedule at risk", "Does the switchgear submittal meet our spec?", "Here's a photo of today's delivery note, check it against the PO".

- **Plans first** and shows the plan: each step names the tool or specialist that handles it.
- **Works from the project's own records:** submittal log, purchase orders, schedule, past lead times, vendor list, the mailbox, Word and PDF specs, and site photos.
- **Calls specialists only when a step needs one:**
  - `schedule_risk` and `lead_time`: plain code.
  - `spec_check`: AI. Code checks that every quote it gives is in the file.
  - `delivery_check`: compares a site photo with the PO lines.
- **Carries a job over several simulated days.** It chases vendors once, waits, wakes when they reply, updates the log, and copes with a late reply, a slipped date, a missing attachment and a server outage.
- **Asks a human before anything that can't be undone.** Each email or order runs at most once, even after a crash or restart.
- **Catches disagreements instead of passing them on.** A vendor email that contradicts its own submittal, or a PO promise that past deliveries say is unrealistic, becomes a "conflict" for a human.
- **Returns JSON with a source for every finding** (file, location, exact quote) and a confidence score. Code checks each quote; a finding whose quote isn't in the file is removed and handed to a human. Names, tags and PO numbers that don't exist in the data are flagged.
- **Remembers across jobs, with sources.** For example, how many days each vendor took to reply. Later jobs see these as "from memory", never as new findings.
- **Runs as an MCP server,** so Kaya's Amber can hand it jobs directly.
- **Handles jobs it was never built for.** "Which purchase orders will arrive after the schedule needs them?" uses the same agent and tools, plus memory from earlier jobs.

## How we built it

- The desktop app is Electron + React, with a document reader for Word, PDF, Excel and CSV, BM25 passage search, a dark UI and microphone dictation.
- **The agent core is plain TypeScript with no Electron.** The desktop app, the MCP server and the tests all share it.
- **It keeps its own SQLite database** (`node:sqlite`) of jobs, actions, approvals and project memory. Every step is saved in one transaction, so it resumes after a restart.
- **Models:** Google Gemini (`gemini-3.5-flash-lite`) through its OpenAI-compatible API, with tool calling and image input. Groq (`openai/gpt-oss-120b`) is the fallback. Calls are paced under Gemini's free limit of 15 requests a minute.
- **MCP:** the official TypeScript SDK over stdio.
- **Sample data:** all of it is fictional, written by us (a 20 MW data centre called Project Alpha). The Word spec is made with the `docx` package; the PDFs and the delivery-note photo are rendered by Electron.
- **Testing:** 137 unit tests use a scripted fake model. `npm run demo:check` runs four real jobs end to end with the real model.

## Challenges we ran into

- **Free-tier limits.** Our first full run hit Gemini's 15 requests a minute and Groq's 8,000 tokens a minute. We measured both and now pace Gemini calls. Older tool results are shortened before each call, and requests are trimmed to fit Groq.
- **Small models paraphrase quotes.** Exact matching removed true findings. We now also accept near-verbatim quotes (at least 85% of the words in order), but every number must match exactly, so "65 kA" never passes for "50 kA".
- **Losing the thread over many days.** The agent sometimes forgot whom it had chased. Now every wake-up includes the job's own saved record: its plan, the emails it sent, its log edits and what it was waiting for.
- **Judgment must not depend on the prompt alone.** Some checks are in code: an email claiming an attachment that isn't there can't mark a submittal received; specialist disagreements are recorded as conflicts; a vendor's later emails are checked against its submittal.

## Accomplishments we're proud of

- **One agent, four kinds of job.** Chasing over five days, a spec check, a photo check, and a question it was never prepared for.
- **The restart test.** Stop the app mid-job, start again: it carries on, with no repeated step and no second email.
- **A clear trail.** A project manager can follow every step: plan, log, approvals, conflicts, sources.

## What we learned

Grounding, approvals and the audit trail matter more than a bigger model. And checks done in code are more reliable than instructions in a prompt.

## What's next

- Connect to real mailboxes, document stores and scheduling tools through MCP.
- Let a person edit a draft email before approving it.
- Compare promised dates against the vendor's live order status.
- Add more specialists (RFIs, change orders, inspections).
- Package the app as a signed installer.

## Built with

TypeScript, Node.js, Electron, React, SQLite (`node:sqlite`), pdf.js, `@xmldom/xmldom`, docx, Google Gemini API, Groq API, Model Context Protocol TypeScript SDK, Zod, Vitest, Playwright
