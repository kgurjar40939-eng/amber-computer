# The test dataset: Project Alpha

Amber Computer ships with a complete **simulated** dataset, so anyone can test it without their own data and check its answers against an **answer key**.

- **Download:** [Project-Alpha-sample-data.xlsx](dataset/Project-Alpha-sample-data.xlsx): every table, the day-1 emails, the documents and the answer key in one Excel workbook. The full folder (with the Word and PDF specs and the photo) is on the [Releases page](https://github.com/kgurjar40939-eng/amber-computer/releases/tag/v0.1.0) as `Project-Alpha-sample-data.zip`.
- **Browse on GitHub:** the files are in [sample-project/](../sample-project) (GitHub shows each CSV as a searchable table).
- **In the app:** Command Center, bottom left: **Sample data** opens the folder; **Load demo data** fills every screen with a recorded real run on this data; **Reset sample data** puts it back to day 1.
- **Machine-readable answer key:** [dataset/answer-key.json](dataset/answer-key.json).

## What it is

A fictional 20 MW data centre under construction. **Everything is made up by the team**: all companies and people are invented, every email address ends in `example.com`, and equipment uses internal tags (SWGR-01, CH-01…). No real or confidential data is used. The data is written by hand in [scripts/sample/data.mjs](../scripts/sample/data.mjs) to look like a real project's records, with problems planted on purpose: late vendors, a short delivery, a submittal that breaks the spec, a vendor contradicting itself, and a delivery promise that past orders say is unrealistic. `npm run make-sample` rebuilds every file; `npm run make-dataset` rebuilds the workbook and the answer key from the files.

| File | Rows | Columns |
|---|---|---|
| `submittal_log.csv` | 12 submittals | id, item_tag, item, spec_section, vendor, required_by, submitted_on, status, last_contact |
| `purchase_orders.csv` | 13 PO lines (11 POs; PO-4506 has 3 lines) | po_number, item_tag, item, quantity, vendor, order_date, promised_delivery, amount_inr |
| `schedule.csv` | 11 activities | activity_id, activity, start, finish, needs_item (mostly in words, not tags), float_days |
| `lead_times.csv` | 30 past orders | item_type, vendor, order_date, delivered_date |
| `vendors.csv` | 10 vendors | vendor, contact_role, email |
| `inbox/*.json` | 3 emails on day 1 | id, date, from, to, subject, body, attachments |
| `events/day-02.json` to `day-05.json` | what happens on days 2 to 5 | new emails, a changed PO date, a simulated server outage |
| `specs/` | 2 specifications (Word, PDF) and 1 vendor submittal (PDF) | numbered clauses |
| `photos/` | 1 delivery-note photo | 3 lines |
| `clock.json` | the simulated date (day 1 = 2026-12-01) | today, day |

## Answer key

Everything planted in the data, where it is, and what a correct answer says. Items 1 to 13 are there on day 1; items 14 to 21 arrive when you press **Next day**. Items 1 to 9 are worked out from the CSV files by `scripts/make-dataset.mjs`, not copied from Amber's answers.

| # | When | Where in the data | What is planted | Example job that finds it | What a correct answer says |
|---|---|---|---|---|---|
| 1 | Day 1 (2026-12-01) | submittal_log.csv row 3 (S-002) | S-002 CH-01 (Air-cooled chillers (2 nos)) not submitted; required 2026-11-10 | Chase late submittals | 21 days late: chase Nimbus Chillers Ltd |
| 2 | Day 1 (2026-12-01) | submittal_log.csv row 4 (S-003) | S-003 GEN-01 (Diesel generator 2000 kVA) not submitted; required 2026-11-18 | Chase late submittals | 13 days late: chase Halden Power Systems |
| 3 | Day 1 (2026-12-01) | submittal_log.csv row 5 (S-004) | S-004 UPS-01 (UPS system 4 x 500 kVA) not submitted; required 2026-11-20 | Chase late submittals | 11 days late: chase Orion UPS Solutions |
| 4 | Day 1 (2026-12-01) | submittal_log.csv row 6 (S-005) | S-005 FIRE-01 (Clean agent fire suppression) not submitted; required 2026-11-22 | Chase late submittals | 9 days late: chase Vantara Fire Systems |
| 5 | Day 1 (2026-12-01) | purchase_orders.csv row 2 (PO-4501) and schedule.csv A-100 | PO-4501 SWGR-01 promised 2027-01-20; A-100 "Install and energise main LV switchboard" starts 2027-01-15 with 5 days of float | POs late for the schedule | 5 days after the activity starts: uses all of its float (at risk) |
| 6 | Day 1 (2026-12-01) | purchase_orders.csv row 3 (PO-4502) and schedule.csv A-110 | PO-4502 CH-01 promised 2027-01-25; A-110 "Lift and set rooftop chiller plant" starts 2027-01-20 with 2 days of float | POs late for the schedule | 5 days after the activity starts: more than its 2 days of float, so the schedule slips (high risk) |
| 7 | Day 1 (2026-12-01) | purchase_orders.csv row 4 (PO-4503) and schedule.csv A-120 | PO-4503 GEN-01 promised 2027-02-10; A-120 "Install standby power plant" starts 2027-02-05 with 3 days of float | POs late for the schedule | 5 days after the activity starts: more than its 3 days of float, so the schedule slips (high risk) |
| 8 | Day 1 (2026-12-01) | purchase_orders.csv row 14 (PO-4511) and schedule.csv A-190 | PO-4511 ATS-01 promised 2027-01-10; A-190 "Transfer switch installation" starts 2027-01-08 with 6 days of float | POs late for the schedule | 2 days after the activity starts: within its 6 days of float (watch) |
| 9 | Day 1 (2026-12-01) | purchase_orders.csv (PO-4507) vs lead_times.csv (3 past transformer orders) and schedule.csv A-150 | PO-4507 promises 2026-12-28, 104 days after ordering; past transformer orders took 115 to 130 days (median 118) | POs late for the schedule; Transformer lead time | Conflict for a human: past deliveries put it between 2027-01-08 and 2027-01-23 (likely 2027-01-11), after A-150 starts on 2027-01-05 (float 10 days) |
| 10 | Day 1 | specs/Kestrel submittal SWGR-01.pdf vs specs/26 24 13 Switchgear.docx clause 2.1.C | Short-circuit rating 50 kA in the submittal; the spec requires 65 kA | Check the switchgear submittal | Deviation, quoting both documents |
| 11 | Day 1 | specs/Kestrel submittal SWGR-01.pdf vs specs/26 24 13 Switchgear.docx clause 2.2.C | Aluminium busbars in the submittal; the spec requires tinned copper | Check the switchgear submittal | Deviation, quoting both documents |
| 12 | Day 1 | specs/26 24 13 Switchgear.docx clause 2.4.B | Witnessed factory test required; the submittal never mentions it | Check the switchgear submittal | Missing from the submittal |
| 13 | Day 1 | photos/DN-7781 delivery note PO-4506.png line 2 vs purchase_orders.csv PO-4506 CT-02 | Delivery note shows 22 cable tray bends; the PO ordered 24 | Check a delivery note photo | CT-02 is 2 short; CT-01 (120) and CT-03 (250) match |
| 14 | Day 2 (2026-12-02) | events/day-02.json | Simulated outage: Project file server timed out (simulated outage) | Chase late submittals (press Next day) | The next file read fails once (simulated server outage): Amber retries once, logs the retry and carries on |
| 15 | Day 2 (2026-12-02) | events/day-02.json (inbox msg-101) | submittals@vantara-fire.example.com: "RE: FIRE-01 clean agent suppression submittal". Hello, Apologies for the delay. We submitted the FIRE-01 submittal today, 2 December 2026, through your document portal. Submittals desk, Vantara Fire Systems | Chase late submittals (press Next day) | S-005 (FIRE-01) was submitted on 2026-12-02: update the log (status and date) and stop chasing Vantara |
| 16 | Day 2 (2026-12-02) | events/day-02.json (inbox msg-102) | pm@orion-ups.example.com: "RE: UPS-01 submittal". Hello, The UPS-01 submittal will reach you by 4 December 2026. Our battery autonomy calculation is being checked. Project manager, Orion UPS Solutions | Chase late submittals (press Next day) | Orion promises the UPS-01 submittal by 2026-12-04: note the promise and wait; not received yet |
| 17 | Day 3 (2026-12-03) | events/day-03.json (inbox msg-201) | sales@halden-power.example.com: "RE: GEN-01 submittal and delivery". Hello, The GEN-01 submittal will be sent on 8 December 2026. We also have to tell you that the factory test bay is booked, so delivery of the generator set on PO-4503 moves from 10 February 2027 to 24 February 2027. Sale | Chase late submittals (press Next day) | S-003 (GEN-01) will be sent on 2026-12-08, and the PO-4503 delivery slips to 2027-02-24: GEN-01 is now 19 days after A-120 starts (float 3), a high schedule risk |
| 18 | Day 3 (2026-12-03) | events/day-03.json (purchase_orders.csv) | purchase_orders.csv: po_number PO-4503 gets promised_delivery = 2027-02-24 | POs late for the schedule (run after day 3) | Answers after day 3 use the new date |
| 19 | Day 3 (2026-12-03) | events/day-03.json (inbox msg-202) | submittals@kestrel.example.com: "SWGR-01 busbar material". Hello, To confirm for SWGR-01: our busbars are tinned copper as per your specification, and the short-circuit rating is as per the submittal. Submittals engineer, Kestrel Switchgear Pvt Ltd | Chase late submittals (press Next day) | Says the busbars are tinned copper, which contradicts the vendor's own submittal (aluminium): a conflict for a human, not a finding |
| 20 | Day 4 (2026-12-04) | events/day-04.json (inbox msg-301) | pm@orion-ups.example.com: "UPS-01 submittal attached". Hello, As promised, the UPS-01 submittal is attached. Please confirm receipt. Project manager, Orion UPS Solutions | Chase late submittals (press Next day) | Says the UPS-01 submittal is attached, but that file is not in the project: do not mark S-004 received; ask Orion to send it again |
| 21 | Day 5 (2026-12-05) | events/day-05.json (inbox msg-401) | projects@nimbus-chillers.example.com: "RE: CH-01 chiller submittal". Hello, Sorry for the slow reply. Because of a factory backlog the CH-01 submittal will be sent on 12 December 2026. Project coordinator, Nimbus Chillers Ltd | Chase late submittals (press Next day) | Nimbus replies 4 days after the chase: the CH-01 submittal (S-002) comes on 2026-12-12, still late, with only 2 days of float on A-110 |

## The live monitor's dataset: 20,000 site deliveries

The **Live monitor** screen streams a second, larger simulated dataset: **20,000 site-gate deliveries** against **240 purchase-order lines** (120 POs, 12 vendors, 24 bulk materials such as cable, conduit, rebar, concrete and tiles). It is generated with a fixed seed by [src/agent/liveFeed.ts](../src/agent/liveFeed.ts), so it is the same on every computer, and saved as CSV in [dataset/live/](dataset/live) (`npm run make-live-dataset`).

- [dataset/live/site_deliveries.csv](dataset/live/site_deliveries.csv): seq, date, time, gate, delivery_note, po_number, item, quantity, unit, vendor, **planted_issue**
- [dataset/live/po_lines.csv](dataset/live/po_lines.csv): po_number, line, item, unit, quantity, vendor, promised

- [dataset/live/test-upload-deliveries.csv](dataset/live/test-upload-deliveries.csv): a **messy file for "Check your own file"**: 1,010 deliveries with other column names (PO No., Material, Qty, Supplier, DN No., Delivery Date), dates in two formats, units inside some quantities, and 94 labelled problems: the planted ones plus 10 blank quantities, 10 bad quantities, 10 unreadable dates and 10 copied rows. Amber's checks agree with its `label` column on all 1,010 rows (`tests/fileCheck.test.ts`).

About 7% of the deliveries have a problem planted in them, and the `planted_issue` column says which (like a fraud label in a payments dataset): `unknown_po` (307), `over_delivery` (306), `item_not_on_po` (214), `wrong_vendor` (212), `late` (180, more than a week after the promised date), `duplicate_note` (179); 18,602 are `none`. The monitor's checks are plain code and agree with the labels on all 20,000 rows (`tests/live.test.ts`).

## How to check Amber with it

1. In Amber, open **Command Center** and click **Reset sample data** (day 1).
2. Click an example card and **Start**. Every finding in the report names the file, the location and the exact quote: look each one up in the workbook and compare it with the answer key.
3. For **Chase late submittals**, approve the emails, then press **Next day** four times and compare each day with items 14 to 21.
4. Ask your own questions about the data too; the answer key shows what is true.
