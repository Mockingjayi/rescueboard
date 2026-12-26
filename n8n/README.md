# RescueBoard Phase 3B: n8n daily digest workflow, prepared

Status: workflow prepared and ready to import. The n8n trial has NOT been started. Do not start the 14 day trial until the demo window is ready, because the clock runs whether we use it or not.

The permanent alert layer is Apps Script Telegram in `apps-script/Code.gs`. This n8n workflow is the visible automation layer for portfolio and demo. If the trial ends, Apps Script keeps sending the digest.

## What the workflow does

1. Schedule trigger: every day at 7:00 am, timezone Africa/Lagos.
2. HTTP GET: reads batches from the Apps Script web app endpoint, with the sync key as a query parameter.
3. Code node: calculates expired, urgent, value at risk and Todays 5, then writes the digest text.
4. Telegram node: sends the digest to the owner chat.
5. HTTP POST: logs an activity row back in the Sheet through Apps Script action `addActivity`.

## Import steps, when trial day comes

1. Start the n8n trial only when ready to build, test and record the demo inside 14 days.
2. In n8n, Workflows, Import from File, choose `rescueboard-daily-digest.workflow.json`.
3. Read the sticky note first. Replace every PLACEHOLDER.
4. In the two HTTP nodes, replace `PLACEHOLDER_DEPLOYMENT_ID` with your Apps Script web app deployment id, and set the sync key through n8n credentials or environment. Never commit the real key back to GitHub.
5. Create a Telegram credential in n8n named RescueBoard Telegram Bot, using the BotFather token. Select it on the Telegram node and replace `PLACEHOLDER_TELEGRAM_CHAT_ID` with your chat id.
6. Click Execute Workflow once as a test. Confirm the Telegram message arrives and the Sheet Activity tab gains a row.
7. Activate the workflow. Confirm timezone shows Africa/Lagos.
8. Export the finished workflow from n8n, remove any real key, token, chat id and deployment id, then commit the cleaned export back here.

## Safety rules

1. No real sync key, bot token, chat id or deployment id in this repo, ever.
2. Placeholders only in the committed JSON.
3. Apps Script remains the permanent sender. n8n is a second sender for demo, so turn one off if double messages annoy you.
4. Synthetic demo data only until a real pharmacy validates the tool.
