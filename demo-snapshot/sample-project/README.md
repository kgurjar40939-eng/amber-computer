# Project Alpha: fictional sample project

**Everything in this folder is made up.** Project Alpha is a fictional 20 MW data centre. All companies, people and addresses are invented, every email address uses `example.com`, and equipment is named with internal tags (SWGR-01, CH-01…) instead of real product model numbers. No client or confidential data was used.

We wrote the data by hand in [`scripts/sample/data.mjs`](../scripts/sample/data.mjs), based on how submittals, purchase orders and schedules are usually kept on a construction project. Two scripts turn it into files:

- `npm run make-sample` rebuilds everything, including the Word file, the PDFs and the photo (it uses Electron, which is already part of the app).
- `npm run reset-sample` puts the CSV and JSON files back to day 1 (2026-12-01), empties `outbox/` and `drafts/`, and deletes `./amber-jobs.db` so jobs start fresh. It keeps the Word file, PDFs and photo.

## What each file is

| File | What it holds | How we made it |
|---|---|---|
| `submittal_log.csv` | 12 submittals (id, item tag, spec section, vendor, required date, status, last contact). Four are more than 7 days late on day 1: S-002 CH-01, S-003 GEN-01, S-004 UPS-01, S-005 FIRE-01 | Written from `data.mjs` |
| `purchase_orders.csv` | 11 POs, one row per PO line (PO-4506 has three lines) | Written from `data.mjs` |
| `schedule.csv` | 11 activities with start, finish, the item each needs and its float. Most rows name items in words ("Standby diesel genset", "Main LV switchboard"), not by tag, so linking records takes work. CH-01 and GEN-01 sit on activities with 2–3 days of float; UPS-01 and FIRE-01 have 25–30 | Written from `data.mjs` |
| `lead_times.csv` | 30 past orders (item type, vendor, order date, delivered date), so deliveries can be forecast as ranges. Some types have one past order, others five | Written from `data.mjs` |
| `vendors.csv` | Vendor, contact role and email | Written from `data.mjs` |
| `specs/26 24 13 Switchgear.docx` | Switchgear spec in Word, with numbered articles (1.1, 2.1…) and lettered clauses | `docx` package |
| `specs/23 64 16 Chillers.pdf` | Chiller spec as a three-page PDF with numbered clauses | HTML printed to PDF by Electron |
| `specs/Kestrel submittal SWGR-01.pdf` | The vendor's switchgear submittal. It deviates from clause 2.1.C (50 kA instead of 65 kA) and 2.2.C (aluminium instead of tinned copper busbars), and never mentions 2.4.B (witnessed factory test) | HTML printed to PDF by Electron |
| `photos/DN-7781 delivery note PO-4506.png` | A photo of a delivery note for PO-4506. Line 2 (CT-02) shows 22, the PO ordered 24 | HTML template captured as PNG by Electron |
| `inbox/` | Vendor emails as JSON files (id, date, from, to, subject, body, attachments) | Written from `data.mjs` |
| `outbox/`, `drafts/` | Empty at the start. Amber writes sent emails and drafts here (no real email is ever sent) | |
| `events/day-02.json` … `day-05.json` | What happens on later simulated days (see below) | Written from `data.mjs` |
| `clock.json` | Today's simulated date. "Next day" moves it forward | Written from `data.mjs` |

## What happens on later days

| Day | Events |
|---|---|
| 2 (2026-12-02) | The project file server fails once (the next read-only tool call times out, then works on the automatic retry). Vantara replies that FIRE-01 was submitted. Orion says UPS-01 will arrive by 4 December |
| 3 (2026-12-03) | Halden replies late: GEN-01 submittal on 8 December, and the generator delivery on PO-4503 slips from 2027-02-10 to 2027-02-24 (the PO file changes). Kestrel emails that its busbars are tinned copper, which contradicts its own submittal (aluminium) |
| 4 (2026-12-04) | Orion says the UPS-01 submittal is attached, but the attachment is missing from the project |
| 5 (2026-12-05) | Nimbus finally replies about CH-01 (4 days after a chase on day 1): the submittal will come on 12 December |
