# RescueBoard Phase 2: Google Sheets plus Apps Script

This connects RescueBoard to one shared Google Sheet, so Windows and phone can work from the same batches. Demo mode stays the default for public visitors. Nothing connects until a person pastes their own Apps Script URL and sync key into the Data view.

## What each part does

1. Google Sheets is the shared database. Tabs: Batches, Activity, Settings.
2. Apps Script is the free backend. It reads and writes the Sheet for the app.
3. RescueBoard stays a static PWA on GitHub Pages. It saves connection details on the device only if Remember on this device stays checked. Unchecked, they live only in sessionStorage for that session.

## Setup, step by step

Use your automation account for this setup, not your main account for jobs and important mail. The Sheet, Apps Script project, triggers, and Script Properties should all live under that automation account.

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

## Phase 3A: Telegram daily digest, permanent layer

This is the free permanent alert layer. It keeps working after any n8n trial ends, because Apps Script runs it on a daily trigger.

Status: live for the owner demo. The bot @RescueBoardAlertsBot sent a test digest received on 2026-12-26. Use a dedicated automation account for the Sheet, Apps Script project, triggers, and bot properties, and keep the main account for jobs and important mail. Token and chat id live only in Script Properties. No token, chat id, sheet id, endpoint, or sync key is in this repo.

### Create the Telegram bot

1. Open Telegram and search for BotFather. Check it is the official BotFather account.
2. Send `/newbot`.
3. Give the bot a display name, for example RescueBoard Alerts.
4. Give it a username ending in bot, for example rescueboard_alerts_bot. Pick your own if taken.
5. BotFather replies with a bot token. Treat it like a password. Do not paste it into GitHub, chat screenshots, or Code.gs.
6. Open your new bot chat and press Start. Send it one message, for example hello. A bot cannot message you first until you start it.

### Get your chat id

1. In a browser, open the Telegram getUpdates address for your bot, using your token in place of the placeholder: `https://api.telegram.org/botPLACEHOLDER_TOKEN/getUpdates`
2. Find the chat object in the reply and copy its id number. That is your chat id.
3. Close that tab. Do not share the address, because it contains your token.

### Add Script Properties

In the Apps Script project, gear icon, Project Settings, Script Properties, add:

1. `TELEGRAM_BOT_TOKEN`: the BotFather token.
2. `TELEGRAM_CHAT_ID`: your chat id number.
3. `ALERT_EMAIL`: optional fallback email. If Telegram is missing or fails and this is set, the digest goes by email instead.
4. `APP_URL`: optional. Defaults to the public RescueBoard demo link.

### Turn on the daily trigger and test

1. Paste the latest Code.gs, then Deploy, Manage deployments, edit, New version, Deploy. The web app URL stays the same.
2. In the Apps Script editor, choose function `setupDailyTrigger` and click Run. Approve permissions if Google asks. This creates a 7:00 am Africa/Lagos daily digest trigger and a 7:05 am urgent alert trigger. Running it again replaces old ones, so it is safe to repeat.
3. Test now without waiting: choose `sendTelegramDigest` and Run. You should get the digest in Telegram, and an activity row is logged in the Sheet.
4. Or test through the web app with your sync key: POST action `sendDigestNow`, or `sendUrgentNow` for expired and 7 day batches only.
5. To stop alerts, run `removeDailyTrigger`.

### What the digest says

Expired quarantine count and value, urgent 0 to 30 day count and value, total value at risk inside 90 days, Todays 5 with shelf, days left, value, owner and next action, plus the app link. Urgent alert fires only when a batch is expired or inside 7 days.
