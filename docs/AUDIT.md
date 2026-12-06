# Phase 0 audit: what Amber Computer is today

Audit date: 6 December 2026. Baseline: typecheck clean, **143 of 143 unit tests pass** (fake model, no network). The four demo jobs ran end to end with the real model earlier the same day (`docs/demo-check-results.json`). Everything below was checked in the code, not taken from documentation.

## Architecture map

```
src/renderer/   React window (6.7k lines). Jobs screen is home; Chat, Chats, Files, Settings, About visible.
     │ window.amber (preload, 137 IPC channels, each handler validates its arguments)
src/main/       Electron main process (7.7k lines): app shell, chat, settings, encrypted keys (DPAPI),
     │          app database (amber.db, 14 migrations), files, voice, jobs bridge (jobs.ts)
src/agent/      Agent core, no Electron (3.2k lines, 26 files): planner loop, tools, specialists,
     │          truth checks, memory, simulated days, security checks; own SQLite file amber-jobs.db
src/mcp/        MCP server over stdio (one file) on the same agent core
src/shared/     Types and code used on both sides: job data shapes, the document reader
sample-project/ Fictional data the agent works on; scripts/ builds and resets it
tests/          18 unit test files (vitest)    e2e/  10 Playwright files (outdated, see below)
```

## Feature status

| Status | Features |
|---|---|
| **Implemented and tested** | Planner loop with per-step saving and resume after restart · tools by risk (read, reversible with undo data, irreversible with approval and idempotency key, control) · specialists `schedule_risk`, `lead_time`, `delivery_check` (code) and `spec_check` (AI, quotes verified) · conflict detection · truth checks on findings (quotes, names, confidence) · project memory with required sources · record linking (`find_item`) · document reading (Word, PDF, Excel, PowerPoint, CSV, text, RTF, email files) · photo reading · Gemini with paced free-tier use, Groq fallback · MCP server (checked with the MCP Inspector) · Jobs screen (approvals, Next day, live log, report, panels) · Windows installer · prompt-injection flagging, secret redaction, path and attachment checks (new today) |
| **Simulated, clearly labelled** | Email (`send_email` writes to `outbox/`; the mailbox is `inbox/` files) · orders (`place_order` writes a file) · the calendar (`clock.json` and `events/day-NN.json`, moved by Next day) |
| **In the code, hidden from navigation, not re-verified in Amber** | Notes (Obsidian), Hermes agent bridge (needs the separate Hermes program), Automation, Projects, Memory screen, Agents/saved prompts, History, Privacy, Help (11 screens) |
| **Present but not verified end to end** | Microphone dictation (needs the voice engine download in Settings › Voice; the button reports that correctly) · Chat with documents and photos (unchanged code, not re-tested after the rename) · quick-chat window (hotkey) |
| **Broken / outdated** | Playwright tests in `e2e/` were written before the Jobs screen and are not maintained (`npm run test:e2e` is expected to fail) |
| **Not implemented** (requested in the master prompt) | User accounts, roles and project-level permissions · several projects at once · user-made agents and workflows · real scheduler · OpenClaw adapter · business integrations (real email, calendar, storage) · RFI and procurement modules · OCR for scanned PDFs · central approval and audit centres · light theme · local-model routing for jobs |

## Security findings

| # | Finding | Severity | Status |
|---|---|---|---|
| S1 | The Gemini and Groq keys were pasted into the chat that built this app, and `brand.zip` (a project archive in the folder) contains `.env` with both keys | **High** | **Owner must revoke both keys and create new ones.** The keys were never committed to git. The zip is in `.gitignore` |
| S2 | A plain-text copy of `.env` was placed in `%APPDATA%\Amber Computer\` for the installed app | Medium | **Fixed:** removed. Save new keys in Settings › AI models (encrypted with Windows DPAPI) |
| S3 | Text in documents, emails and photos reaches the model without being marked as untrusted | High | **Fixed:** the system prompt says tool content is data; content that tries to instruct the AI is flagged in the tool result and the log, and every approval in that job starts with a warning. Tested |
| S4 | The MCP `start_job` tool could attach any file on the PC (for example `.ssh` keys), which the agent could then read | High | **Fixed:** attachments must be documents or photos up to 50 MB, outside Windows, Program Files, other apps' data and credential folders. Tested |
| S5 | A link (junction or symlink) inside the project could lead outside it | Medium | **Fixed:** real paths are checked. Tested |
| S6 | Error messages and logs could contain a key if a provider echoed it | Low | **Fixed:** keys are masked before logging or saving. Tested |
| S7 | No user accounts or roles; the MCP server trusts whoever starts it | Medium (single-user desktop app) | Open: by design for a local app today; needed before any shared or server deployment |
| S8 | Irreversible actions | — | Already safe: human approval, one run per idempotency key (UNIQUE in SQLite), recipients limited to `vendors.csv`, rejected actions never retried. Tested |
| S9 | Job files and databases are stored unencrypted in the user's profile | Low | Open: relies on Windows account security |
| S10 | Installer is not code-signed | Low | Open: SmartScreen warns on first run |
| S11 | Jobs send document text and photos to Google (and Groq on fallback) | Info | Open: the Chat screen's "keep files on this computer" setting does not apply to jobs; to be documented and made a setting |

## Dependencies

- `npm audit --omit=dev` (what ships at runtime): **0 known vulnerabilities**.
- `npm audit` (including build tools): 16 (4 low, 11 moderate, 1 high). The high one is `tar`, used only by the installer builder. npm's suggested fix downgrades `electron-builder` to an older major version, so it was not applied.
- `katex` (maths rendering, bundled into the window): low-severity advisory; the fix is a new major version, left for a tested upgrade.
- Licence inventory: 224 runtime packages (MIT 208, ISC 10, BSD-3 3, BSD-2 2, Apache-2.0 1), written to `resources/THIRD_PARTY_NOTICES.txt` by `npm run licences` and shipped with the installer.

## Provenance

- One file is marked as adapted from another project: `src/main/ai/ollamaInstall.ts` ("Adapted from FAINT AI's engine setup"), the optional installer for the local Ollama engine. The note is kept. **Open question for the owner:** FAINT AI's licence or written permission. If it is the owner's own project, a line saying so is enough.
- No other file mentions FAINT AI.

## Phase 1 (core architecture), done on the `platform` branch

| Item | What changed | Test |
|---|---|---|
| Migrations | Versioned migrations for `amber-jobs.db` (`schema_meta`); an existing database is copied to `<file>.before-v<N>.bak` before an upgrade | Old-format database upgrades with its data and a backup |
| Task leases | `lease_owner` / `lease_until` on jobs; a process only runs a job it holds the lease for, renews it each step and releases it at the end; a crashed process's job is taken over after 5 minutes | A job leased by another process is not run; it runs once the lease is free |
| Policy layer | `policy.ts`: allow, approval or deny for every tool call; refused tools are hidden from the model; irreversible always needs approval | Denied tool is hidden and blocked; reversible tool needs approval when the policy says so |
| Argument checks | `schema.ts` checks every call against the tool's JSON schema before it runs | Missing required argument is refused with a clear message |
| Audit log | `audit.ts`: hash-chained governance events, redacted; `get_audit` over MCP | Chain verifies; editing a row is detected at that row |

## Technical debt

- Settings store keys for six cloud providers, but jobs use only Gemini and Groq.
- Two SQLite files (`amber.db` for chat, `amber-jobs.db` for jobs); fine for now, to be unified behind one migration system.
- Hidden screens add about 3k lines that are not exercised by tests.
- The outdated e2e suite should be rewritten around the Jobs screen.
