# RescueBoard Command Center

RescueBoard helps small pharmacies give every at risk batch a path to resolution.

It is not just an expiry reminder database. It shows what value is at risk, where it sits on the shelves, which five jobs matter today, who owns the next action, and whether value was truly recovered.

Status: local open source ready demo. Synthetic data only. Expected impact only, not yet measured.

## Demo story

1. Open Dashboard. See value at risk, urgent batches, expired batches, Todays 5, Shelf Radar, expiry radar, and honest money states on the home screen.
2. Tap a red shelf, KPI, or expiry bucket. The app jumps to Batches with that filter already applied.
3. Work Todays 5. Each job explains why it is urgent and what to do next.
4. Open an expired batch. Try a saleable status. The hard rule blocks it and points to quarantine.
5. Open a near expiry batch. Generate a supplier return draft, edit it, approve it as a human, and copy it.
6. Mark an outcome confirmed only after sale or supplier credit. Watch confirmed recovered change.

## Features

1. Overview stats and honest money states: at risk, in progress, confirmed recovered, written off.
2. Expiry radar: expired, 0 to 30 days, 31 to 60 days, 61 to 90 days, monitor.
3. Shelf Radar tiles coloured by worst bucket, clickable to filter.
4. Todays 5 ranked rescue jobs with why and next action.
5. Rescue action board grouped by status.
6. Batch list with search and bucket, shelf, and status filters.
7. Batch detail view with action updates and expired quarantine hard rule.
8. Supplier return draft generator: editable, copy button, human approval state, outcome tracking.
9. CSV import and export, add batch form, reset synthetic demo.
10. Activity log and localStorage persistence on one device.
11. Value at risk by supplier chart in plain CSS.
12. Installable PWA with offline cache. No build step. No accounts. No API keys.
13. App shell navigation with five views: Dashboard, Batches, Action Board, Suppliers, and Data. Desktop uses the left sidebar. Phone uses a bottom tab bar. Hash links such as `#dashboard` and `#batches` keep the current view on refresh and support the back button.

## Navigation and devices

Dashboard is the home screen. It keeps only the main summary: KPIs, honest money states, Todays 5, Shelf Radar summary, and expiry radar. Batches holds search, filters, and the full table. Action Board groups rescue work by status. Suppliers shows value at risk by supplier and recent activity. Data holds storage explanation, add batch, CSV import and export, and reset.

On Windows and other desktop systems, use the left sidebar. The content area scrolls inside the current view. On phone, the sidebar collapses to a top brand bar and navigation moves to a five tab bottom bar with large tap targets and safe area padding. The batch drawer becomes full width on phone.

## Run locally

From this folder:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

Run logic tests:

```bash
node tests/logic.test.js
```

## Deploy free on GitHub Pages

1. Create a public GitHub repository.
2. Push this folder contents to the repository root, or set Pages to publish from the folder that contains `index.html`.
3. In GitHub, open Settings, then Pages.
4. Choose deploy from branch, select the main branch and root folder.
5. Open the published link on phone and desktop. Use Add to Home Screen or Install where supported.

No server, database, or paid plan is required for the demo.

## CSV format

```csv
Product,Batch,Quantity,Unit cost NGN,Expiry date,Supplier,Shelf location,Action status
Paracetamol 500mg tablets,PCM-2408,120,450,2027-01,Supplier A,Shelf A1,Needs review
```

Expiry date can be `YYYY-MM-DD` or `YYYY-MM`. Month and year expiry is treated as end of month. Confirm that rule with a pharmacist before real use.

A sample file is in `data/sample-import.csv`. Synthetic demo source data is in `data/demo-batches.json`.

## Data and safety rules

1. Synthetic demo data only in this repo.
2. No client data. No credentials. No API keys.
3. Imported CSV data stays in the browser on one device.
4. Expired batches cannot return to saleable states in the interface.
5. Supplier drafts are templates. A human must review and approve before sending anywhere.
6. Recovered value counts only after confirmed sale or supplier credit. Disposal is written off, never recovered.
7. This tool gives no medical advice and makes no NAFDAC or PCN compliance claim.

## Limitations

1. Default demo is single device localStorage. Shared staff data needs the optional Phase 2 Sheet connection on each device.
2. No logins, roles, audit grade history, barcode scanning, POS, sales, or dispensing.
3. Value at risk uses entered unit cost. It is not audited loss.
4. Demo expiry dates are generated from today using offsets, so the demo never goes stale.
5. Licensed under the MIT License. See `LICENSE`.

## Phase 2: shared Sheet sync

RescueBoard can connect to one shared Google Sheet through a bound Apps Script web app, so Windows and phone work from the same batches. Demo mode remains the default for public visitors. No sheet URL or key is built into this repo or the public demo.

Setup guide: `apps-script/README.md`. Backend code: `apps-script/Code.gs`. In short: paste Code.gs into the spreadsheet Apps Script editor, set a private `SYNC_KEY` script property, deploy as a web app, then paste the web app URL and key into RescueBoard Data view, Connect shared Sheet, on each device.

Honest limits: this is demo grade security. Connection saving is the user's choice. Remember on this device is checked by default and saves the URL and key in that browser localStorage, so the app pulls on load. Uncheck it on a shared pharmacy device and the connection lives only in sessionStorage for that session. Disconnect clears both. Anyone with the URL and key can read and write that sheet. Rotate the key if it leaks. Keep real client stock out of a demo sheet.

## Phase 3: Telegram alerts and n8n workflow

Telegram digest is live for the owner demo: a daily digest at 7:00 am Africa/Lagos, an urgent alert for expired or 7 day batches, and an email fallback. The bot is @RescueBoardAlertsBot. A test digest was received on 2026-12-26. The Sheet and Apps Script backend run under the owner's automation account, separate from the main account used for jobs and important mail. Token and chat id live only in Script Properties. No token, chat id, sheet id, endpoint, or sync key is in this repo. Setup guide: `apps-script/README.md`.

Phase 3 is complete. The n8n workflow in `n8n/rescueboard-daily-digest.workflow.json` is live in the owner demo workspace at rescueboard.app.n8n.cloud: schedule, read batches, calculate Todays 5, send Telegram, log activity. The automation account trial had already expired, so the owner chose to start the trial on the main account on 2026-12-26. It runs for 14 days, ending around 2027-01-09. The workflow, RescueBoard Daily Digest, is published and active daily at 7:00 am Africa/Lagos. A test execution succeeded on 2026-12-26, and the corrected Telegram digest at 3:06 pm showed 2 expired batches at NGN 75,200, 13 urgent batches in the 0 to 30 day window, NGN 2,001,650 total value at risk, and 48 total batches. n8n attribution is turned off. Apps Script also sends in the 7:00 to 8:00 am window, so a double digest is possible while both senders are active. Apps Script stays the permanent sender after the trial ends. Guide: `n8n/README.md`.

## Later adapters

Good next steps, each as a separate issue:

1. Airtable adapter: sync batches and action states for owners who already use Airtable.
2. Gemini drafts: optional AI polish for supplier drafts, with human approval and no key in browser code.
3. Snap to Log: camera assisted intake with staff confirmation of every field.

## Visual assets

The pharmacy shelf illustration in `assets/pharmacy-shelves.svg` is an original flat SVG created for this project. No external stock image, hotlink, or third party licence is involved. It is decorative only and carries no product or medical claim.

## Contributing

See `CONTRIBUTING.md` and `docs/ISSUES.md`. Beginner friendly issues are listed there for No Code Community members and first time contributors.

## Licence

MIT. See `LICENSE`. Copyright 2026 Oladimeji Daniel Odeyemi.
