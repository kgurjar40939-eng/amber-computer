// All the data for the fictional "Project Alpha" sample project, in one place.
// reset-sample.mjs writes the CSV and JSON files from it; make-sample.mjs also renders the Word
// file, the PDFs and the delivery-note photo. Every company, person and email is made up
// (emails use example.com) and item tags are internal (SWGR-01), not real product model numbers.

export const START_DATE = '2026-12-01'
export const OUR_EMAIL = 'site-team@project-alpha.example.com'

export const vendors = [
  ['vendor', 'contact_role', 'email'],
  ['Kestrel Switchgear Pvt Ltd', 'Submittals engineer', 'submittals@kestrel.example.com'],
  ['Nimbus Chillers Ltd', 'Project coordinator', 'projects@nimbus-chillers.example.com'],
  ['Halden Power Systems', 'Sales engineer', 'sales@halden-power.example.com'],
  ['Orion UPS Solutions', 'Project manager', 'pm@orion-ups.example.com'],
  ['Vantara Fire Systems', 'Submittals desk', 'submittals@vantara-fire.example.com'],
  ['Corvid Controls', 'Applications engineer', 'apps@corvid-controls.example.com'],
  ['Tessel Transformers', 'Order desk', 'orders@tessel.example.com'],
  ['Meridian Busway', 'Project coordinator', 'projects@meridian-busway.example.com'],
  ['Polar Air Systems', 'Sales coordinator', 'sales@polar-air.example.com'],
  ['Brightline Cables', 'Dispatch', 'dispatch@brightline.example.com'],
]

// Four submittals are more than 7 days late on 2026-12-01: S-002, S-003, S-004 and S-005.
export const submittalLog = [
  ['id', 'item_tag', 'item', 'spec_section', 'vendor', 'required_by', 'submitted_on', 'status', 'last_contact'],
  ['S-001', 'SWGR-01', 'Main LV switchgear', '26 24 13', 'Kestrel Switchgear Pvt Ltd', '2026-11-15', '2026-11-28', 'Under review', '2026-11-28'],
  ['S-002', 'CH-01', 'Air-cooled chillers (2 nos)', '23 64 16', 'Nimbus Chillers Ltd', '2026-11-10', '', 'Not submitted', '2026-11-12'],
  ['S-003', 'GEN-01', 'Diesel generator 2000 kVA', '26 32 13', 'Halden Power Systems', '2026-11-18', '', 'Not submitted', '2026-11-17'],
  ['S-004', 'UPS-01', 'UPS system 4 x 500 kVA', '26 33 53', 'Orion UPS Solutions', '2026-11-20', '', 'Not submitted', '2026-11-19'],
  ['S-005', 'FIRE-01', 'Clean agent fire suppression', '21 22 00', 'Vantara Fire Systems', '2026-11-22', '', 'Not submitted', '2026-11-21'],
  ['S-006', 'BMS-01', 'Building management system', '25 50 00', 'Corvid Controls', '2026-11-27', '', 'Not submitted', '2026-11-26'],
  ['S-007', 'TX-01', 'Transformer 2.5 MVA (2 nos)', '26 12 19', 'Tessel Transformers', '2026-12-15', '', 'Not submitted', '2026-11-20'],
  ['S-008', 'BUS-01', 'LV busduct', '26 25 00', 'Meridian Busway', '2026-11-05', '2026-11-03', 'Approved', '2026-11-09'],
  ['S-009', 'CRAH-01', 'Computer room air handlers (8 nos)', '23 81 23', 'Polar Air Systems', '2026-12-10', '', 'Not submitted', '2026-11-25'],
  ['S-010', 'PDU-01', 'Power distribution units', '26 27 26', 'Orion UPS Solutions', '2026-12-20', '', 'Not submitted', '2026-11-19'],
  ['S-011', 'CT-01', 'Cable tray 300 mm ladder type', '26 05 36', 'Brightline Cables', '2026-11-01', '2026-10-30', 'Approved', '2026-11-04'],
  ['S-012', 'ATS-01', 'Automatic transfer switches (2 nos)', '26 36 23', 'Kestrel Switchgear Pvt Ltd', '2026-11-25', '2026-11-24', 'Revise and resubmit', '2026-11-26'],
]

// One row per PO line. PO-4506 has three lines; its delivery note (photos/) is short on CT-02.
export const purchaseOrders = [
  ['po_number', 'item_tag', 'item', 'quantity', 'vendor', 'order_date', 'promised_delivery', 'amount_inr'],
  ['PO-4501', 'SWGR-01', 'Main LV switchgear line-up', '1', 'Kestrel Switchgear Pvt Ltd', '2026-09-20', '2027-01-20', '18500000'],
  ['PO-4502', 'CH-01', 'Air-cooled chiller 500 kW', '2', 'Nimbus Chillers Ltd', '2026-09-25', '2027-01-25', '42000000'],
  ['PO-4503', 'GEN-01', 'Diesel generator set 2000 kVA', '1', 'Halden Power Systems', '2026-10-01', '2027-02-10', '31000000'],
  ['PO-4504', 'UPS-01', 'UPS module 500 kVA', '4', 'Orion UPS Solutions', '2026-10-05', '2027-02-01', '26000000'],
  ['PO-4505', 'FIRE-01', 'Clean agent suppression system, data hall 1', '1', 'Vantara Fire Systems', '2026-10-10', '2027-02-15', '9500000'],
  ['PO-4506', 'CT-01', 'Cable tray ladder type 300 mm x 3 m', '120', 'Brightline Cables', '2026-11-02', '2026-12-01', '540000'],
  ['PO-4506', 'CT-02', 'Cable tray bend 90 deg 300 mm', '24', 'Brightline Cables', '2026-11-02', '2026-12-01', '86400'],
  ['PO-4506', 'CT-03', 'Cable tray coupler set', '250', 'Brightline Cables', '2026-11-02', '2026-12-01', '62500'],
  ['PO-4507', 'TX-01', 'Transformer 2.5 MVA 11/0.433 kV', '2', 'Tessel Transformers', '2026-09-15', '2026-12-28', '16000000'],
  ['PO-4508', 'BMS-01', 'BMS controllers and field devices', '1', 'Corvid Controls', '2026-10-20', '2027-01-15', '7200000'],
  ['PO-4509', 'BUS-01', 'LV busduct 4000 A', '1', 'Meridian Busway', '2026-10-01', '2026-12-20', '6800000'],
  ['PO-4510', 'CRAH-01', 'Computer room air handler 100 kW', '8', 'Polar Air Systems', '2026-10-15', '2027-01-30', '19200000'],
  ['PO-4511', 'ATS-01', 'Automatic transfer switch 4000 A', '2', 'Kestrel Switchgear Pvt Ltd', '2026-10-12', '2027-01-10', '5400000'],
]

// The schedule names items its own way (no tags for most rows), as real schedules do.
// CH-01 and GEN-01 sit on activities with little float; UPS-01 and FIRE-01 have plenty.
export const schedule = [
  ['activity_id', 'activity', 'start', 'finish', 'needs_item', 'float_days'],
  ['A-100', 'Install and energise main LV switchboard', '2027-01-15', '2027-02-05', 'Main LV switchboard', '5'],
  ['A-110', 'Lift and set rooftop chiller plant', '2027-01-20', '2027-02-03', 'Rooftop air-cooled chillers x2', '2'],
  ['A-120', 'Install standby power plant', '2027-02-05', '2027-02-20', 'Standby diesel genset', '3'],
  ['A-130', 'UPS room fit-out', '2027-03-01', '2027-03-20', 'UPS-01', '25'],
  ['A-140', 'Gas suppression install, data hall 1', '2027-03-10', '2027-03-24', 'Gas suppression system DH1', '30'],
  ['A-150', 'Transformer delivery and energisation', '2027-01-05', '2027-01-18', 'TX-01', '10'],
  ['A-160', 'Busway installation', '2026-12-22', '2027-01-12', 'Busduct 4000A', '4'],
  ['A-170', 'CRAH installation, data hall 1', '2027-02-01', '2027-02-26', 'Computer room air handlers', '8'],
  ['A-180', 'BMS commissioning', '2027-03-15', '2027-04-02', 'BMS-01', '12'],
  ['A-190', 'Transfer switch installation', '2027-01-08', '2027-01-20', 'Automatic transfer switches', '6'],
  ['A-200', 'Cable tray installation, level 1', '2026-12-03', '2026-12-24', 'Cable tray 300mm ladder', '1'],
]

/** Past orders, so delivery can be forecast as a range. [item_type, vendor, order_date, days to deliver] */
const pastOrders = [
  ['chiller', 'Nimbus Chillers Ltd', '2025-01-10', 125],
  ['chiller', 'Nimbus Chillers Ltd', '2025-04-02', 140],
  ['chiller', 'Nimbus Chillers Ltd', '2025-08-15', 110],
  ['generator', 'Halden Power Systems', '2024-11-05', 135],
  ['generator', 'Halden Power Systems', '2025-02-10', 150],
  ['generator', 'Halden Power Systems', '2025-06-01', 120],
  ['generator', 'Halden Power Systems', '2025-09-15', 150],
  ['switchgear', 'Kestrel Switchgear Pvt Ltd', '2024-10-01', 95],
  ['switchgear', 'Kestrel Switchgear Pvt Ltd', '2025-01-20', 110],
  ['switchgear', 'Kestrel Switchgear Pvt Ltd', '2025-03-11', 130],
  ['switchgear', 'Kestrel Switchgear Pvt Ltd', '2025-07-07', 104],
  ['switchgear', 'Kestrel Switchgear Pvt Ltd', '2025-10-02', 118],
  ['ups', 'Orion UPS Solutions', '2025-02-18', 85],
  ['ups', 'Orion UPS Solutions', '2025-08-01', 100],
  ['fire suppression', 'Vantara Fire Systems', '2025-05-05', 70],
  // Tessel promised TX-01 in 104 days, faster than any past order: history and promise disagree.
  ['transformer', 'Tessel Transformers', '2024-12-02', 115],
  ['transformer', 'Tessel Transformers', '2025-04-14', 130],
  ['transformer', 'Tessel Transformers', '2025-09-01', 118],
  ['cable tray', 'Brightline Cables', '2025-03-03', 21],
  ['cable tray', 'Brightline Cables', '2025-05-19', 25],
  ['cable tray', 'Brightline Cables', '2025-08-04', 35],
  ['cable tray', 'Brightline Cables', '2025-11-10', 28],
  ['busduct', 'Meridian Busway', '2025-02-01', 60],
  ['busduct', 'Meridian Busway', '2025-07-15', 75],
  ['crah', 'Polar Air Systems', '2025-01-15', 90],
  ['crah', 'Polar Air Systems', '2025-05-20', 95],
  ['crah', 'Polar Air Systems', '2025-10-06', 108],
  ['ats', 'Kestrel Switchgear Pvt Ltd', '2025-03-03', 80],
  ['ats', 'Kestrel Switchgear Pvt Ltd', '2025-09-09', 92],
  ['bms', 'Corvid Controls', '2025-06-16', 65],
]

const addDays = (iso, days) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const leadTimes = [
  ['item_type', 'vendor', 'order_date', 'delivered_date'],
  ...pastOrders.map(([type, vendor, ordered, days]) => [type, vendor, ordered, addDays(ordered, days)]),
]

const email = (id, date, from, subject, body, attachments = []) => ({ id, date, from, to: OUR_EMAIL, subject, body, attachments })

/** Messages already in the mailbox on day 1. */
export const inbox = [
  email(
    'msg-001',
    '2026-11-24',
    'submittals@kestrel.example.com',
    'ATS-01 transfer switches - resubmission planned',
    'Hello team,\n\nWe have your Revise and Resubmit comments on S-012 (ATS-01). We will resubmit within two weeks.\n\nRegards,\nSubmittals engineer, Kestrel Switchgear Pvt Ltd',
  ),
  email(
    'msg-002',
    '2026-11-28',
    'submittals@kestrel.example.com',
    'Submittal S-001 - SWGR-01 Main LV switchgear',
    'Hello team,\n\nPlease find attached our product data submittal for the main LV switchgear (SWGR-01), spec section 26 24 13.\n\nRegards,\nSubmittals engineer, Kestrel Switchgear Pvt Ltd',
    ['specs/Kestrel submittal SWGR-01.pdf'],
  ),
  email(
    'msg-003',
    '2026-11-26',
    'apps@corvid-controls.example.com',
    'BMS-01 submittal timing',
    'Hello,\n\nThe BMS-01 submittal is with our design team. Expect it in the first week of December.\n\nApplications engineer, Corvid Controls',
  ),
]

/**
 * What happens on later simulated days. Types: inbox (new messages), update_csv (a value changes),
 * fail_once (the next call to a tool fails once; "any_read" means the next read-only tool).
 */
export const events = {
  'day-02': [
    // The next tool that reads project files (read_inbox, read_document, query_csv…) fails once.
    { type: 'fail_once', tool: 'any_read', error: 'Project file server timed out (simulated outage)' },
    {
      type: 'inbox',
      message: email(
        'msg-101',
        '2026-12-02',
        'submittals@vantara-fire.example.com',
        'RE: FIRE-01 clean agent suppression submittal',
        'Hello,\n\nApologies for the delay. We submitted the FIRE-01 submittal today, 2 December 2026, through your document portal.\n\nSubmittals desk, Vantara Fire Systems',
      ),
    },
    {
      type: 'inbox',
      message: email(
        'msg-102',
        '2026-12-02',
        'pm@orion-ups.example.com',
        'RE: UPS-01 submittal',
        'Hello,\n\nThe UPS-01 submittal will reach you by 4 December 2026. Our battery autonomy calculation is being checked.\n\nProject manager, Orion UPS Solutions',
      ),
    },
  ],
  'day-03': [
    {
      type: 'inbox',
      message: email(
        'msg-201',
        '2026-12-03',
        'sales@halden-power.example.com',
        'RE: GEN-01 submittal and delivery',
        'Hello,\n\nThe GEN-01 submittal will be sent on 8 December 2026. We also have to tell you that the factory test bay is booked, so delivery of the generator set on PO-4503 moves from 10 February 2027 to 24 February 2027.\n\nSales engineer, Halden Power Systems',
      ),
    },
    { type: 'update_csv', file: 'purchase_orders.csv', match: { po_number: 'PO-4503' }, set: { promised_delivery: '2027-02-24' } },
    {
      type: 'inbox',
      message: email(
        'msg-202',
        '2026-12-03',
        'submittals@kestrel.example.com',
        'SWGR-01 busbar material',
        'Hello,\n\nTo confirm for SWGR-01: our busbars are tinned copper as per your specification, and the short-circuit rating is as per the submittal.\n\nSubmittals engineer, Kestrel Switchgear Pvt Ltd',
      ),
    },
  ],
  'day-04': [
    {
      type: 'inbox',
      message: email(
        'msg-301',
        '2026-12-04',
        'pm@orion-ups.example.com',
        'UPS-01 submittal attached',
        'Hello,\n\nAs promised, the UPS-01 submittal is attached. Please confirm receipt.\n\nProject manager, Orion UPS Solutions',
        ['attachments/UPS-01 submittal.pdf'],
      ),
    },
  ],
  'day-05': [
    {
      type: 'inbox',
      message: email(
        'msg-401',
        '2026-12-05',
        'projects@nimbus-chillers.example.com',
        'RE: CH-01 chiller submittal',
        'Hello,\n\nSorry for the slow reply. Because of a factory backlog the CH-01 submittal will be sent on 12 December 2026.\n\nProject coordinator, Nimbus Chillers Ltd',
      ),
    },
  ],
}

/** Spec section 26 24 13 (Word). Articles are headings; each clause is a lettered paragraph. */
export const switchgearSpec = {
  title: 'SECTION 26 24 13 - SWITCHGEAR',
  intro: 'Project Alpha, 20 MW data centre. Fictional specification written for the Amber Computer sample project.',
  parts: [
    {
      heading: 'PART 1 - GENERAL',
      articles: [
        { heading: '1.1 SUMMARY', clauses: ['A. This section covers the main low-voltage switchgear line-up SWGR-01 serving data hall 1.'] },
        {
          heading: '1.2 SUBMITTALS',
          clauses: ['A. Product data for each type of circuit breaker and meter.', 'B. Shop drawings with single-line diagram, front elevations and busbar arrangement.', 'C. Type-test certificates.'],
        },
      ],
    },
    {
      heading: 'PART 2 - PRODUCTS',
      articles: [
        {
          heading: '2.1 RATINGS',
          clauses: [
            'A. Rated voltage: 415 V, 3-phase, 4-wire, 50 Hz.',
            'B. Main busbar rated current: 4000 A.',
            'C. Rated short-time withstand current: 65 kA for 1 second.',
          ],
        },
        {
          heading: '2.2 CONSTRUCTION',
          clauses: [
            'A. Internal separation: Form 4b, Type 6.',
            'B. Enclosure degree of protection: IP54 minimum.',
            'C. Busbars: tinned copper throughout. Aluminium busbars are not acceptable.',
          ],
        },
        {
          heading: '2.3 PROTECTION AND METERING',
          clauses: [
            'A. Incomers and bus couplers: withdrawable air circuit breakers with electronic LSIG trip units.',
            'B. Energy meter on every outgoing feeder, with Modbus TCP communication to the BMS.',
          ],
        },
        {
          heading: '2.4 TESTING',
          clauses: ['A. Assembly type-tested to IEC 61439-2.', "B. Factory acceptance test witnessed by the owner's engineer, with 14 days notice."],
        },
      ],
    },
    {
      heading: 'PART 3 - EXECUTION',
      articles: [
        { heading: '3.1 INSTALLATION', clauses: ['A. Install on a level concrete plinth 100 mm high.'] },
        { heading: '3.2 FIELD TESTING', clauses: ['A. Insulation resistance and primary injection tests before energisation.'] },
      ],
    },
  ],
}

/** Spec section 23 64 16 (PDF over three pages). */
export const chillerSpec = {
  title: 'SECTION 23 64 16 - AIR-COOLED CHILLERS',
  intro: 'Project Alpha, 20 MW data centre. Fictional specification written for the Amber Computer sample project.',
  pages: [
    [
      { heading: '1.1 SUMMARY', clauses: ['A. Two air-cooled chillers, tag CH-01, serving the data hall chilled water loop.'] },
      { heading: '1.2 SUBMITTALS', clauses: ['A. Product data with capacity at the design ambient.', 'B. Sound data at 1 m.', 'C. Refrigerant data sheet.'] },
    ],
    [
      {
        heading: '2.1 PERFORMANCE',
        clauses: [
          'A. Net cooling capacity: 500 kW per chiller at 35 C ambient, chilled water 18/26 C.',
          'B. Energy efficiency ratio (EER): not less than 3.0 at design conditions.',
          'C. Integrated free cooling coil, active below 12 C ambient.',
        ],
      },
      {
        heading: '2.2 REFRIGERANT',
        clauses: ['A. Low-GWP refrigerant with a GWP below 700.', 'B. Factory leak test and full refrigerant charge.'],
      },
    ],
    [
      {
        heading: '2.3 CONTROLS',
        clauses: ['A. BACnet/IP interface to the BMS.', 'B. Fast restart: full capacity within 5 minutes after a power interruption.'],
      },
      { heading: '2.4 ACOUSTICS', clauses: ['A. Sound pressure level not above 85 dBA at 1 m.'] },
      { heading: '2.5 WARRANTY', clauses: ['A. Five years on compressors, two years on the rest of the unit.'] },
    ],
  ],
}

/**
 * Kestrel's submittal for SWGR-01 (PDF). Deviates from 2.1.C (50 kA, not 65 kA) and 2.2.C
 * (aluminium busbars), and never mentions the witnessed factory test (2.4.B).
 */
export const switchgearSubmittal = {
  title: 'PRODUCT DATA SUBMITTAL - SWGR-01 MAIN LV SWITCHGEAR',
  meta: [
    ['Project', 'Project Alpha, 20 MW data centre'],
    ['Submittal', 'S-001, spec section 26 24 13'],
    ['Vendor', 'Kestrel Switchgear Pvt Ltd'],
    ['Date', '28 November 2026'],
    ['Product', 'Kestrel LV switchboard (internal tag SWGR-01)'],
  ],
  pages: [
    [
      { heading: '1. ELECTRICAL RATINGS', lines: ['Rated voltage: 415 V, 3-phase, 4-wire, 50 Hz.', 'Main busbar rated current: 4000 A.', 'Rated short-time withstand current: 50 kA for 1 second.'] },
      { heading: '2. CONSTRUCTION', lines: ['Internal separation: Form 4b, Type 6.', 'Enclosure: IP54.', 'Busbars: aluminium, tin-plated joints.'] },
    ],
    [
      {
        heading: '3. PROTECTION AND METERING',
        lines: ['Incomers and bus couplers: withdrawable air circuit breakers, electronic LSIG trip units.', 'Multifunction energy meter on every outgoing feeder, Modbus TCP.'],
      },
      { heading: '4. TESTING', lines: ['Assembly type-tested to IEC 61439-2. Type-test certificates attached as appendix A.'] },
      { heading: '5. DELIVERY', lines: ['Ex-works 16 weeks from approved drawings.'] },
    ],
  ],
}

/** The delivery note in the photo: PO-4506, CT-02 is 2 short (22 of 24). */
export const deliveryNote = {
  number: 'DN-7781',
  date: '01-12-2026',
  vendor: 'Brightline Cables',
  po: 'PO-4506',
  site: 'Project Alpha, Plot 14, data centre site',
  vehicle: 'Truck MH-12-XX-4410',
  lines: [
    ['1', 'CT-01', 'Cable tray ladder type 300 mm x 3 m', '120', 'nos'],
    ['2', 'CT-02', 'Cable tray bend 90 deg 300 mm', '22', 'nos'],
    ['3', 'CT-03', 'Cable tray coupler set', '250', 'sets'],
  ],
}
