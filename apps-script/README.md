# RescueBoard Phase 2: Google Sheets plus Apps Script

This connects RescueBoard to one shared Google Sheet, so Windows and phone can work from the same batches. Demo mode stays the default for public visitors. Nothing connects until a person pastes their own Apps Script URL and sync key into the Data view.

## What each part does

1. Google Sheets is the shared database. Tabs: Batches, Activity, Settings.
2. Apps Script is the free backend. It reads and writes the Sheet for the app.
3. RescueBoard stays a static PWA on GitHub Pages. It saves connection details on the device only if Remember on this device stays checked. Unchecked, they live only in sessionStorage for that session.

## Setup, step by step

1. Open your RescueBoard spreadsheet in Google Sheets.
2. Click Extensions, then Apps Script.
3. Delete any starter code in Code.gs.
4. Paste the full contents of `apps-script/Code.gs` from this repo.
5. Click the gear icon, Project Settings.
6. Under Script Properties, add a property named `SYNC_KEY` with your private sync key as the value. Never put the key in Code.gs or in GitHub.
7. Click Deploy, then New deployment.
8. Choose type: Web app.
9. Execute as: Me.
10. Who has access: Anyone. The sync key still protects every request.
11. Click Deploy. Google will ask you to authorize the script. Review and allow it, because it only touches this spreadsheet.
12. Copy the Web app URL. It ends with `/exec`.
13. Open RescueBoard, go to Data, open Connect shared Sheet.
14. Paste the Apps Script URL and the same sync key. Leave Remember on this device checked on your own computer or phone, or uncheck it on a shared device for a session only connection. Click Connect.
15. Click Pull from Sheet. You should see the shared batches load.
16. Repeat steps 13 to 15 on your phone with the same URL and key.

## How sync behaves

1. With a connection saved, the app pulls from the Sheet on load.
2. If pull fails, the app falls back to local demo data and says so in sync status.
3. Adding a batch, changing status, saving or approving a draft, importing CSV, and resetting the demo push the full batch list back to the Sheet, debounced so rapid taps send once.
4. Pull and Push buttons in the Data view force a sync at any time.
5. Disconnect removes the URL and key from that browser only. The Sheet is untouched.

## Security notes, honest version

1. This is demo grade security. If Remember on this device is checked, the URL and key are saved in that browser localStorage and anyone opening the app on that device can sync. Uncheck it on shared devices for a session only connection. Disconnect clears both storages.
2. Anyone with both the web app URL and the key can read and write the demo Sheet. Treat the pair like a password.
3. Never commit the key or your sheet URL to GitHub. The public demo must stay clean.
4. If the key leaks, change the `SYNC_KEY` script property, redeploy a new version, and reconnect each device.
5. Keep real client stock out of a demo sheet. A production version needs real logins, roles, and audit history.
6. Expired batches cannot be saved with a saleable status. The backend enforces the same quarantine hard rule as the app.

## Updating the backend later

Edit Code.gs, then Deploy, Manage deployments, edit, New version, Deploy. The web app URL stays the same.
