/**
 * RescueBoard Phase 2 and 3 backend.
 * Bound to the RescueBoard Demo Data spreadsheet.
 * The sync key lives in Script Properties as SYNC_KEY. Never hardcode it here.
 */
var BATCH_COLUMNS = ["id","product","batchCode","quantity","unitCost","expiryDate","supplier","shelf","status","owner","dueDate","outcomeConfirmed","draftState","notes","updatedAt"];
var STATUSES = ["Needs review","Move to front","Return requested","Returned","Quarantined","Disposed","Monitor"];
var SALEABLE_STATUSES = ["Needs review","Move to front","Monitor"];

function doGet(e) {
  try {
    checkKey_(e && e.parameter ? e.parameter.key : "");
    return json_({ ok: true, batches: readBatches_(), activity: readActivity_(), serverTime: new Date().toISOString() });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    checkKey_(body.key);
    var action = body.action;
    if (action === "replaceAll") {
      var batches = validateBatches_(body.batches);
      writeBatches_(batches);
      if (Array.isArray(body.activity)) writeActivity_(body.activity);
      return json_({ ok: true, action: action, count: batches.length });
    }
    if (action === "upsertBatch" || action === "updateBatch") {
      var batch = validateBatch_(body.batch);
      upsertBatch_(batch);
      return json_({ ok: true, action: action, id: batch.id });
    }
    if (action === "addActivity") {
      addActivity_(body.text);
      return json_({ ok: true, action: action });
    }
    if (action === "sendDigestNow") {
      return json_({ ok: true, action: action, result: sendTelegramDigest() });
    }
    if (action === "sendUrgentNow") {
      return json_({ ok: true, action: action, result: sendUrgentAlert() });
    }
    throw new Error("Unknown action.");
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function checkKey_(provided) {
  var expected = PropertiesService.getScriptProperties().getProperty("SYNC_KEY");
  if (!expected) throw new Error("SYNC_KEY script property is not set.");
  if (!provided || String(provided) !== expected) throw new Error("Invalid sync key.");
}

function spreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  if (id) return SpreadsheetApp.openById(id);
  return SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name) {
  var sheet = spreadsheet_().getSheetByName(name);
  if (!sheet) throw new Error("Missing sheet tab: " + name);
  return sheet;
}

function readBatches_() {
  var values = sheet_("Batches").getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0].map(String);
  return values.slice(1).filter(function (row) { return row[0]; }).map(function (row) {
    var batch = {};
    headers.forEach(function (header, i) { batch[header] = row[i]; });
    batch.quantity = Number(batch.quantity) || 0;
    batch.unitCost = Number(batch.unitCost) || 0;
    batch.expiryDate = dateText_(batch.expiryDate);
    batch.dueDate = dateText_(batch.dueDate);
    batch.outcomeConfirmed = batch.outcomeConfirmed === true || String(batch.outcomeConfirmed).toLowerCase() === "true";
    return batch;
  });
}

function readActivity_() {
  var values = sheet_("Activity").getDataRange().getValues();
  if (values.length < 2) return [];
  return values.slice(1).filter(function (row) { return row[1]; }).map(function (row) {
    return { at: dateText_(row[0]) || new Date().toISOString(), text: String(row[1]) };
  }).slice(-80).reverse();
}

function writeBatches_(batches) {
  var sheet = sheet_("Batches");
  var now = new Date().toISOString();
  var rows = batches.map(function (b) {
    return BATCH_COLUMNS.map(function (col) {
      if (col === "updatedAt") return now;
      if (col === "outcomeConfirmed") return b.outcomeConfirmed ? "true" : "false";
      return b[col] === undefined || b[col] === null ? "" : b[col];
    });
  });
  sheet.clearContents();
  sheet.getRange(1, 1, 1, BATCH_COLUMNS.length).setValues([BATCH_COLUMNS]);
  if (rows.length) sheet.getRange(2, 1, rows.length, BATCH_COLUMNS.length).setValues(rows);
  sheet.setFrozenRows(1);
}

function writeActivity_(activity) {
  var sheet = sheet_("Activity");
  var rows = activity.slice(0, 80).map(function (item) {
    return [item.at || new Date().toISOString(), String(item.text || "")];
  }).filter(function (row) { return row[1]; });
  sheet.clearContents();
  sheet.getRange(1, 1, 1, 2).setValues([["at", "text"]]);
  if (rows.length) sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  sheet.setFrozenRows(1);
}

function upsertBatch_(batch) {
  var batches = readBatches_();
  var found = false;
  batches = batches.map(function (b) {
    if (b.id === batch.id) { found = true; return batch; }
    return b;
  });
  if (!found) batches.unshift(batch);
  writeBatches_(batches);
}

function addActivity_(text) {
  if (!text) throw new Error("Activity text is required.");
  sheet_("Activity").appendRow([new Date().toISOString(), String(text).slice(0, 500)]);
}

function validateBatches_(batches) {
  if (!Array.isArray(batches) || batches.length === 0) throw new Error("Batches list is empty.");
  if (batches.length > 5000) throw new Error("Too many batches for this demo backend.");
  return batches.map(validateBatch_);
}

function validateBatch_(batch) {
  if (!batch || typeof batch !== "object") throw new Error("Batch is missing.");
  ["id","product","batchCode","expiryDate","supplier","shelf","status"].forEach(function (field) {
    if (!batch[field] || String(batch[field]).trim() === "") throw new Error("Batch field missing: " + field);
  });
  if (STATUSES.indexOf(batch.status) === -1) throw new Error("Unknown status: " + batch.status);
  batch.quantity = Number(batch.quantity);
  batch.unitCost = Number(batch.unitCost);
  if (!isFinite(batch.quantity) || batch.quantity < 0) throw new Error("Quantity must be zero or more.");
  if (!isFinite(batch.unitCost) || batch.unitCost < 0) throw new Error("Unit cost must be zero or more.");
  var expiry = parseExpiry_(batch.expiryDate);
  if (!expiry) throw new Error("Expiry date is not valid.");
  batch.expiryDate = Utilities.formatDate(expiry, Session.getScriptTimeZone(), "yyyy-MM-dd");
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  if (expiry < today && SALEABLE_STATUSES.indexOf(batch.status) !== -1) {
    throw new Error("Expired batches cannot use a saleable status. Use Quarantined.");
  }
  batch.owner = batch.owner ? String(batch.owner) : "Owner";
  batch.dueDate = batch.dueDate ? String(batch.dueDate) : batch.expiryDate;
  batch.outcomeConfirmed = Boolean(batch.outcomeConfirmed);
  batch.draftState = batch.draftState ? String(batch.draftState) : "None";
  batch.notes = batch.notes ? String(batch.notes) : "";
  return batch;
}

function parseExpiry_(value) {
  var text = String(value).trim();
  var full = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (full) return new Date(Number(full[1]), Number(full[2]) - 1, Number(full[3]));
  var month = text.match(/^(\d{4})-(\d{1,2})$/);
  if (month) return new Date(Number(month[1]), Number(month[2]), 0);
  var parsed = new Date(text);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function dateText_(value) {
  if (!value) return "";
  if (Object.prototype.toString.call(value) === "[object Date]") {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }
  return String(value);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Phase 3A: Telegram daily digest, permanent free layer.
 * Secrets live only in Script Properties:
 * TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, optional ALERT_EMAIL, optional APP_URL.
 * Never hardcode a token or chat id here.
 */

function buildDailyDigest(batches, today) {
  var asOf = today ? new Date(today) : new Date();
  asOf.setHours(0, 0, 0, 0);
  var enriched = (batches || []).map(function (b) { return enrichBatch_(b, asOf); });
  var expired = enriched.filter(function (b) { return b.bucket === "expired" && b.status !== "Disposed"; });
  var urgent = enriched.filter(function (b) { return b.bucket === "urgent"; });
  var atRisk = enriched.filter(function (b) {
    return b.bucket !== "monitor" && b.status !== "Returned" && b.status !== "Disposed";
  }).reduce(function (sum, b) { return sum + b.value; }, 0);
  var top = enriched.filter(function (b) {
    return b.bucket !== "monitor" && ["Returned", "Disposed", "Quarantined"].indexOf(b.status) === -1;
  }).sort(function (a, b) { return rescueScore_(b) - rescueScore_(a); }).slice(0, 5);
  var appUrl = PropertiesService.getScriptProperties().getProperty("APP_URL") || "https://mockingjayi.github.io/rescueboard/";
  var lines = [];
  lines.push("✅ RescueBoard daily digest:");
  lines.push("Date: " + Utilities.formatDate(asOf, "Africa/Lagos", "yyyy-MM-dd"));
  lines.push("");
  lines.push("✅ Expired, quarantine now: " + expired.length + " batches, " + formatNGN_(sumValue_(expired)) + " at risk.");
  lines.push("✅ Urgent, 0 to 30 days: " + urgent.length + " batches, " + formatNGN_(sumValue_(urgent)) + " at risk.");
  lines.push("✅ Total value at risk inside 90 days: " + formatNGN_(atRisk) + ".");
  lines.push("");
  lines.push("Todays 5:");
  if (!top.length) lines.push("✅ No rescue jobs today. Keep monitoring.");
  top.forEach(function (b, i) {
    lines.push("➡️ " + (i + 1) + ". " + b.product + " (" + b.batchCode + "), " + b.shelf + ", " +
      (b.days < 0 ? "expired " + Math.abs(b.days) + " days ago" : b.days + " days left") +
      ", " + formatNGN_(b.value) + ", owner " + (b.owner || "Owner") + ".");
    lines.push("   ✅ Next: " + nextAction_(b));
  });
  lines.push("");
  lines.push("Open RescueBoard: " + appUrl);
  lines.push("Synthetic demo data only until a real pharmacy validates it.");
  return lines.join("\n");
}

function buildUrgentAlert(batches, today) {
  var asOf = today ? new Date(today) : new Date();
  asOf.setHours(0, 0, 0, 0);
  var hot = (batches || []).map(function (b) { return enrichBatch_(b, asOf); })
    .filter(function (b) { return b.days <= 7 && ["Returned", "Disposed"].indexOf(b.status) === -1; })
    .sort(function (a, b) { return a.days - b.days || b.value - a.value; });
  if (!hot.length) return "";
  var appUrl = PropertiesService.getScriptProperties().getProperty("APP_URL") || "https://mockingjayi.github.io/rescueboard/";
  var lines = ["✅ RescueBoard urgent alert:", ""];
  hot.slice(0, 10).forEach(function (b) {
    lines.push("➡️ " + b.product + " (" + b.batchCode + "), " + b.shelf + ", " +
      (b.days < 0 ? "expired " + Math.abs(b.days) + " days ago. Quarantine now." : b.days + " days left. Act today.") +
      " " + formatNGN_(b.value) + ", owner " + (b.owner || "Owner") + ".");
  });
  lines.push("");
  lines.push("Open RescueBoard: " + appUrl);
  return lines.join("\n");
}

function sendTelegramDigest() {
  var text = buildDailyDigest(readBatches_(), new Date());
  var result = deliverAlert_(text, "RescueBoard daily digest");
  addActivity_("Daily digest sent via " + result.channel + ".");
  return result;
}

function sendUrgentAlert() {
  var text = buildUrgentAlert(readBatches_(), new Date());
  if (!text) return { ok: true, sent: false, reason: "No expired or 7 day batches." };
  var result = deliverAlert_(text, "RescueBoard urgent alert");
  addActivity_("Urgent alert sent via " + result.channel + ".");
  return result;
}

function deliverAlert_(text, subject) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty("TELEGRAM_BOT_TOKEN");
  var chatId = props.getProperty("TELEGRAM_CHAT_ID");
  var email = props.getProperty("ALERT_EMAIL");
  var telegramError = "";
  if (token && chatId) {
    try {
      var response = UrlFetchApp.fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify({ chat_id: chatId, text: text }),
        muteHttpExceptions: true
      });
      var code = response.getResponseCode();
      if (code >= 200 && code < 300) return { ok: true, sent: true, channel: "Telegram" };
      telegramError = "Telegram returned HTTP " + code + ".";
    } catch (err) {
      telegramError = String(err && err.message ? err.message : err);
    }
  } else {
    telegramError = "Telegram bot token or chat id not set.";
  }
  if (email) {
    MailApp.sendEmail(email, subject, text + "\n\nTelegram note: " + telegramError);
    return { ok: true, sent: true, channel: "email fallback", telegramError: telegramError };
  }
  throw new Error(telegramError + " Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID, or ALERT_EMAIL, in Script Properties.");
}

function setupDailyTrigger() {
  removeDailyTrigger();
  ScriptApp.newTrigger("sendTelegramDigest")
    .timeBased()
    .atHour(7)
    .nearMinute(0)
    .everyDays(1)
    .inTimezone("Africa/Lagos")
    .create();
  ScriptApp.newTrigger("sendUrgentAlert")
    .timeBased()
    .atHour(7)
    .nearMinute(5)
    .everyDays(1)
    .inTimezone("Africa/Lagos")
    .create();
  return "Daily 7am Africa/Lagos digest and urgent triggers created.";
}

function removeDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    var fn = trigger.getHandlerFunction();
    if (fn === "sendTelegramDigest" || fn === "sendUrgentAlert") ScriptApp.deleteTrigger(trigger);
  });
  return "Daily digest triggers removed.";
}

function enrichBatch_(batch, asOf) {
  var expiry = parseExpiry_(batch.expiryDate);
  var days = expiry ? Math.round((startOfDay_(expiry) - asOf) / 86400000) : 9999;
  var bucket = days < 0 ? "expired" : days <= 30 ? "urgent" : days <= 60 ? "soon" : days <= 90 ? "watch" : "monitor";
  return {
    product: String(batch.product || ""), batchCode: String(batch.batchCode || ""),
    shelf: String(batch.shelf || ""), supplier: String(batch.supplier || ""),
    status: String(batch.status || ""), owner: String(batch.owner || "Owner"),
    days: days, bucket: bucket,
    value: Math.max(0, Number(batch.quantity) || 0) * Math.max(0, Number(batch.unitCost) || 0)
  };
}

function rescueScore_(b) {
  var urgency = { expired: 1000, urgent: 700, soon: 400, watch: 200, monitor: 0 }[b.bucket] || 0;
  return urgency + Math.max(0, 90 - b.days) + Math.min(300, Math.round(b.value / 1000));
}

function nextAction_(b) {
  if (b.bucket === "expired") return "Quarantine now. Remove from saleable shelf.";
  if (b.status === "Return requested") return "Chase supplier reply. Confirm outcome before counting recovered value.";
  if (b.bucket === "urgent") return "Move to front today and ask supplier about return or exchange.";
  if (b.bucket === "soon") return "Check FEFO order and prepare supplier return draft.";
  if (b.bucket === "watch") return "Add to weekly review and confirm shelf position.";
  return "Monitor.";
}

function sumValue_(list) { return list.reduce(function (s, b) { return s + b.value; }, 0); }
function startOfDay_(d) { var x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function formatNGN_(value) {
  return "NGN " + Math.round(Number(value) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
