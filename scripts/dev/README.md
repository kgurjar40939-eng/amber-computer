# Development checks

Scripts used while building Amber Computer to check the app end to end (Playwright drives the real
Electron window with a throw-away data folder) and to check data. Run any of them from the repo
root after `npx electron-vite build`, e.g. `node scripts/dev/live-ui-check.mjs`.

| Script | Checks |
|---|---|
| `ui-check.mjs` | Command Center: a job runs, then is deleted |
| `chat-delete-check.mjs` | Deleting a chat from Recents; the Chats screen |
| `chat-key-check.mjs` | Chat answers with a Gemini key saved in Settings (reads the key from `.env`, never prints it) |
| `reset-check.mjs`, `reset-check-dev.mjs` | Reset sample data (installed build, source build) |
| `sample-btn-check.mjs` | The Sample data button opens the dataset folder |
| `demo-load-check.mjs` | Load demo data fills Command Center, Overview and Audit |
| `live-check.mts`, `live-ui-check.mjs`, `live-shot.mjs` | The live monitor's flags against the planted labels; Start and Stop in the app; its screenshot |
| `file-check.mts`, `upload-check.mjs`, `upload-shot.mjs` | Check your own file: the sample file and the 20,000-row dataset; its screenshot |
| `try-prompts.mts` | Runs example prompts with the real model on a fresh copy of the sample project |
| `save-snapshot.mts` | Saves the finished jobs of an interrupted `make-demo-snapshot` run as `demo-snapshot/` |
| `read-xlsx.mts` | Reads the dataset workbook with Amber's own Excel reader |
