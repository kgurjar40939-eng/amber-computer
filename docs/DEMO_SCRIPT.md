# Amber Computer: 5-minute demo video plan

Record the installed app (or `npm run dev`) full screen, 1440×900 or larger.

**Before recording**, choose one:

- **Live (recommended for the main part):** open **Command Center**, click **Reset sample data** (bottom left) and confirm. Every job is deleted and the sample project goes back to day 1. Make sure a Gemini or Groq key is saved in **Settings › AI models**.
- **Instant (no waiting):** click **Load demo data** instead. Every screen fills with a recorded real run: the four demo jobs finished with reports, the emails sent, memory, Overview numbers and the audit log. Use it to show the finished results, Overview, Approvals and Audit without waiting for the model; then run one short job live (e.g. the delivery-note photo, about 15 seconds).

Free-tier note: Gemini allows 15 requests a minute, so Amber paces itself on long jobs and a step can pause for up to a minute. Cut those pauses in editing, or speak over them.

| Time | What you show | What you say |
|---|---|---|
| 0:00–0:20 | Command Center: the job list on the left, the eight example cards, the message box. Point at the date (Day 1 · 2026-12-01) | "Amber Computer is a general-purpose agent for a construction project engineer. You hand it a job in plain English, like a chat, and it plans, works through the project's records, asks before anything it can't undo, and shows the source of every answer." |
| 0:20–1:20 | Click **Chase late submittals**, then **Start**. Show the plan appearing (each step names its tool or specialist) and the "Working · step N" line. When it stops, show the four email approval cards | "It found four submittals more than a week late, checked the schedule risk with a specialist, and wrote one email per vendor. Sending email can't be undone, so it stops and asks me." |
| 1:20–1:40 | Open **Approvals** (the count is in the menu). Show an email exactly as it will be sent. Approve all four | "Every email or order waits here: approve, reject, or ask for changes. Each one can only ever run once." |
| 1:40–2:30 | Back in Command Center, press **Next day** (bottom left) four times, pausing on each note: day 2 a server outage and two replies; day 3 a late reply, a slipped delivery and a vendor contradicting itself; day 4 an "attached" file that never arrived; day 5 the last reply | "Vendors reply over several days. Amber retries the outage once, updates the log, refuses to mark the missing attachment as received, and flags the contradiction for a human." |
| 2:30–3:00 | The final report: findings with exact quotes and locations, confidence, items at risk with what to do, questions for a human. Click **Action log** to open it | "Every finding cites the file, the location and the exact quote, and code checks the quote. The action log shows every model call, tool, specialist, approval and retry." |
| 3:00–3:30 | Click **New job**, then **Check a delivery note photo**, **Start**. Show the result: CT-02 is 2 short, citing the photo line and the PO row | "Here it reads a site photo line by line and compares it with the purchase order." |
| 3:30–4:05 | **New job**, then **POs late for the schedule**, **Start**. Show **Memory** (reply times learned in job 1) and the transformer conflict | "This job Amber was never built for: same agent, same tools, plus what it remembered from the first job. A PO promise that past deliveries call unrealistic becomes a conflict." |
| 4:05–4:30 | At the top of a job click **Export report** and open the saved Markdown file. Then **Delete** a job, and hover a chat in Recents to show its bin icon | "Any job can be exported as a report or JSON, and jobs and chats can be deleted." |
| 4:20–4:30 | Open **Live monitor**, choose **Fast**, press **Start**: deliveries stream in, flagged ones turn amber with the reason and source. Press **Stop**. Then **Check the sample file** (or **Upload a CSV**): 1,010 rows checked in a fraction of a second, every planted problem found | "A live feed of 20,000 simulated site deliveries, each checked against its purchase order as it arrives. Every planted problem is caught, and nothing else. And you can upload your own delivery file: Amber recognises the columns and checks every row." |
| 4:30–4:50 | Open **Audit and Activity**: the tamper check and the events. Then **Overview** | "Everything is in a tamper-evident audit log, and the Overview shows where every number comes from." |
| 4:50–5:00 | (Optional) the README's MCP section | "And it runs as an MCP server, so Kaya's Amber can hand it jobs directly. Thank you." |

Optional extra: start job 1, close Amber while it is working, open it again and show that it carries on without sending any email twice.

Backup: if the free quota runs out during recording, show the saved real run (`docs/demo-check-output.txt`) and the numbers in `docs/demo-check-results.json`.
