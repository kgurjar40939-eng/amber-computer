# Amber Computer: 5-minute demo video plan

Record the desktop app (`npm run dev`) at 1440×900 or larger. Before recording:

```powershell
npm run reset-sample
```

`reset-sample` puts the sample project back to day 1 and deletes `./amber-jobs.db`. The desktop app keeps its own jobs in `%APPDATA%\Amber Computer\amber-jobs.db`. For a clean start, close the app and delete that file (and its `-wal`/`-shm` files) too. Have the MCP Inspector command from the README ready in a terminal.

Free-tier note: Gemini allows 15 requests a minute, so Amber paces itself. A step can pause for up to a minute. Cut those pauses in editing, or speak over them.

| Time | What you show | What you say |
|---|---|---|
| 0:00–0:20 | The Jobs screen. Point at the date (Day 1 · 2026-12-01) and the Specialists and Project memory panels | "Amber Computer is a general-purpose agent for a construction project engineer. You hand it a job in plain English, like you would to a colleague." |
| 0:20–1:20 | Click **Chase late submittals**, then **Start**. Show the plan appearing (each step names its tool or specialist), the live action log, the `schedule_risk` specialist row, and the four **approval cards** with the exact emails. Approve them | "It plans first, reads the submittal log, links records that name items differently, and calls the schedule-risk specialist. Sending email can't be undone, so it stops and shows me exactly what it will send. Each email can go out once only." |
| 1:20–2:00 | Press **Next day**. Point at the note: a simulated outage plus two vendor replies. In the log, show the `retry` row, then the `update_submittal_log` rows. Press **Next day** again (day 3): Halden replies late and the generator delivery slips to 24 Feb | "Day 2: the file server times out once. Amber retries and carries on, then updates the log from the replies. Day 3: a vendor replies late and moves a delivery date." |
| 2:00–2:40 | While job 1 is working on day 3, **close the app** (Quit from the tray). Reopen with `npm run dev`. Show the job carrying on, and the outbox still holding exactly 4 emails | "I close the app in the middle of the job. On restart it continues from its saved state: no step is repeated and no vendor gets a second email." |
| 2:40–3:00 | Press **Next day** twice (days 4 and 5). Show the refused log update (UPS email claims an attachment that isn't there) and the final report: CH-01 and GEN-01 at risk, with what to do | "Here it showed judgment: Orion said the submittal was attached, but there was no file, so Amber refused to mark it received and asked me instead." |
| 3:00–3:40 | Click **Check a delivery note photo**, then **Start** (the photo is attached). Show the photo file in Explorer for two seconds, then the `read_photo` and `delivery_check` rows and the finding: CT-02 short by 2 | "It reads a site photo, compares every line with the PO, and the finding cites both the photo and the PO row." |
| 3:40–4:15 | Type the never-built-for job: *"Which purchase orders will arrive after the schedule needs them, and what should we do about each?"* Start it. Show **Memory: used** (reply times learned by job 1), the four late POs with actions, and the TX-01 **conflict**: the PO promise vs lead-time history | "Nobody built a workflow for this. Same agent, same tools. It uses what job 1 learned, and when the vendor's promise and the delivery history disagree, it doesn't pick one: it hands the conflict to me." |
| 4:15–4:40 | Open the final report: **Show raw JSON**, scroll through findings with `sources` {file, location, quote} and `confidence`, `needs_human`, `usage` (model, calls, tokens, seconds). Click **Copy JSON** | "Every answer is JSON, with the file, location and exact quote. Code checks each quote really is in that file. A made-up quote gets removed and handed to a human." |
| 4:40–5:00 | Terminal: run the Inspector command from the README (`tools/list`, then `get_memory`) and show the JSON answer | "And it's an MCP server, so Kaya's Amber can hand it jobs directly. Thank you." |

Backup: if the free quota runs out during recording, show the saved real run (`docs/demo-check-output.txt`) and the numbers in `docs/demo-check-results.json`.
