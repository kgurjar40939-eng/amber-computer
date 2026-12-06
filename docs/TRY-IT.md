# Try Amber with the sample data

Amber comes with a complete test project, so you can try every feature without any data of your own. This page explains what is in it, what you can ask, and what you should see.

The whole dataset is also in one Excel workbook with an **answer key** of every planted problem: see [DATASET.md](DATASET.md).

**Before you start:** add a free Gemini or Groq key in **Settings › AI models** (see the [setup guide](Amber-Computer-Setup-Guide.pdf)). Everything else is ready.

## The test project: "Project Alpha"

Project Alpha is a **fictional** 20 MW data centre under construction. All companies, people and emails are invented (every address ends in `example.com`). The data is realistic on purpose: late submittals, vendors who reply late or contradict themselves, a delivery that arrives short, and a schedule with little float.

| File | What it holds | Try asking about |
|---|---|---|
| `submittal_log.csv` | 12 submittals. Four are more than a week late on day 1: S-002 chillers (CH-01), S-003 generator (GEN-01), S-004 UPS (UPS-01), S-005 fire suppression (FIRE-01) | Late submittals, who to chase |
| `purchase_orders.csv` | 11 purchase-order lines with promised delivery dates | Deliveries, late POs |
| `schedule.csv` | 11 activities, the item each needs (often in words, not tags) and its float | Schedule risk |
| `lead_times.csv` | 30 past orders with real delivery times | How long items really take |
| `vendors.csv` | Vendor contacts | Who to email |
| `specs/26 24 13 Switchgear.docx` | Switchgear specification (Word) | Spec compliance |
| `specs/23 64 16 Chillers.pdf` | Chiller specification (PDF) | What the vendor must submit |
| `specs/Kestrel submittal SWGR-01.pdf` | The vendor's switchgear submittal. It breaks two clauses and leaves one out | Spec check |
| `photos/DN-7781 delivery note PO-4506.png` | A photo of a delivery note: one line is 2 units short | Photo vs PO |
| `inbox/` | Vendor emails | What vendors said |

The project has a **simulated calendar** that starts at day 1 (2026-12-01). The **Next day** button (bottom left of Command Center) moves it forward, and things happen:

| Day | What happens |
|---|---|
| 2 | The file server fails once (Amber retries). Vantara says FIRE-01 was submitted. Orion says UPS-01 arrives by 4 December |
| 3 | Halden replies late: the generator delivery slips by two weeks. Kestrel emails that its busbars are tinned copper, which contradicts its own submittal (aluminium) |
| 4 | Orion says the UPS-01 submittal is "attached", but no file arrived |
| 5 | Nimbus finally replies about the chillers |

Emails are never really sent: approved emails are saved as files in `outbox/`.

## Eight things to try

Open **Command Center**. Click **New job** (top left) whenever you want a fresh start, click an example card, then press **Start** (or Enter).

| # | Example card | What to do | What you should see |
|---|---|---|---|
| 1 | **Chase late submittals** | Start. When it stops, approve the emails (on the job or on the **Approvals** screen). Then press **Next day** four times | One chase email per late vendor, each waiting for approval. Over days 2 to 5 the log is updated as vendors reply; the late reply, the slipped delivery, the contradicting email and the missing attachment are all handled. The final report says which submittals put the schedule at risk, with sources |
| 2 | **Check the switchgear submittal** | Start (works best after day 3) | Each deviation (50 kA instead of 65 kA; aluminium instead of tinned copper; no factory witness test) with the exact clause and quote. After day 3, the vendor email that contradicts its own submittal is shown as a **conflict for a human** |
| 3 | **Check a delivery note photo** | Start | Amber reads the photo line by line and finds CT-02 is 2 short (22 delivered, 24 ordered), citing the photo line and the PO row. About 15 seconds |
| 4 | **POs late for the schedule** | Start | POs that arrive after their activity starts, with float, risk and what to do. The transformer PO promises a date that past deliveries say is unrealistic: flagged as a conflict |
| 5 | **Everything on GEN-01** | Start | One item matched across the PO, submittal log, schedule (where it is named in words) and emails |
| 6 | **What the chiller spec requires** | Start | The submittal requirements from the PDF, with clause numbers and quotes |
| 7 | **Transformer lead time** | Start | A delivery **range** from past orders (about 115 to 130 days), the date the schedule needs, and the risk |
| 8 | **What vendors have said** | Start | A summary of the mailbox per vendor and what still needs an answer |

You can also type your own question about the project, for example *"Which vendor is the slowest to reply?"* (after job 1, Amber remembers reply times) or *"Make a table of every submittal and its status"*.

## Other things to try

- **Check your own file** (top of **Live monitor**): click **Check the sample file** to check a messy file of 1,010 deliveries with problems planted in it, or **Upload a CSV** of your own. Every row is checked; flagged rows show what is wrong and where; **Save flagged rows** writes them to a CSV. The sample file is `docs/dataset/live/test-upload-deliveries.csv`.
- **Live monitor** (menu): press **Start** and watch simulated site deliveries stream in, each checked against its purchase order as it arrives. Flagged ones show the reason and source, and appear in **Audit and Activity** and on the **Overview**. Press **Stop** to pause. Try **Fast**.

- **Load demo data** (bottom left of Command Center): fills every screen at once with a recorded real run on this dataset: the four demo jobs finished over five simulated days, the emails that were sent, project memory, and the audit trail in **Audit and Activity**. Good for a quick look; **Reset sample data** starts again from day 1.

- **Plan first** (instead of Start): Amber makes a plan using read-only tools and waits for **Approve plan and run** before it changes anything.
- **Options** (sliders icon in the message box): priority, deadline, short summary or table, and "also ask me before changing records".
- **Attach your own files**: drag a PDF, Word, Excel, CSV or photo onto the message box, or use the paperclip.
- **Answer Amber**: when a job asks you a question, type the answer in the message box and press Enter.
- **Request changes** on the **Approvals** screen: Amber rewrites the email using your note.
- **Export** a job (top of the job): **Export report** saves a Markdown report with every finding, source and step; **JSON** saves everything.
- **Delete** a job: the bin icon in the job list, or **Delete** at the top of the job.
- **Search** jobs: the box under New job.
- **Chat**: ask a quick question in plain chat (no job). Delete a chat with the bin icon next to it in **Recents**, or open **Chats** to search, rename, export, delete one or delete all.
- **Overview**: counts of late submittals, late deliveries and waiting approvals, each with its source.
- **Audit and Activity**: every action and decision, with a tamper check.
- **Reset sample data** (bottom left of Command Center): deletes every job and puts the project back to day 1, so you can run the demo again.
- **Restart test**: start job 1, close Amber while it is working, open it again. It carries on, and no email is sent twice.

## Using your own project

Point Amber at a folder with the same kind of files (CSV logs, specs, photos, an `inbox/` folder of JSON emails) by setting `AMBER_PROJECT` to that folder before starting it from source. See the README for details.
