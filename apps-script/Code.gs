/**
 * RescueBoard Phase 2 backend.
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
