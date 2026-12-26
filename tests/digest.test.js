const fs = require("fs");
const path = require("path");
const assert = require("assert");

// Load Code.gs with Apps Script service stubs, then test digest builders.
const code = fs.readFileSync(path.join(__dirname, "..", "apps-script", "Code.gs"), "utf8");
global.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k === "APP_URL" ? "https://example.test/rescueboard/" : null) }) };
global.Utilities = { formatDate: (d) => d.toISOString().slice(0, 10) };
global.Session = { getScriptTimeZone: () => "Africa/Lagos" };
eval(code);

const today = new Date("2026-12-26T00:00:00");
const batches = [
  { product: "Expired Syrup", batchCode: "EXP-1", quantity: 10, unitCost: 1000, expiryDate: "2026-12-20", supplier: "Supplier A", shelf: "Shelf A1", status: "Needs review", owner: "Staff" },
  { product: "Urgent Tablets", batchCode: "URG-1", quantity: 20, unitCost: 500, expiryDate: "2027-01-05", supplier: "Supplier B", shelf: "Shelf B1", status: "Move to front", owner: "Pharmacist" },
  { product: "Calm Cream", batchCode: "CALM-1", quantity: 5, unitCost: 2000, expiryDate: "2027-09-01", supplier: "Supplier A", shelf: "Shelf C1", status: "Monitor", owner: "Owner" }
];

const digest = buildDailyDigest(batches, today);
assert.ok(digest.includes("✅ RescueBoard daily digest:"), digest);
assert.ok(digest.includes("✅ Expired, quarantine now: 1 batches, NGN 10,000"), digest);
assert.ok(digest.includes("✅ Urgent, 0 to 30 days: 1 batches, NGN 10,000"), digest);
assert.ok(digest.includes("Total value at risk inside 90 days: NGN 20,000"), digest);
assert.ok(digest.includes("➡️ 1. Expired Syrup"), digest);
assert.ok(!digest.includes("\n- "), digest);
assert.ok(!digest.includes("0-30"), digest);
assert.ok(digest.includes("Quarantine now"), digest);
assert.ok(digest.includes("https://example.test/rescueboard/"), digest);

const urgent = buildUrgentAlert(batches, today);
assert.ok(urgent.includes("✅ RescueBoard urgent alert:"), urgent);
assert.ok(urgent.includes("➡️ Expired Syrup"), urgent);
assert.ok(!urgent.includes("\n- "), urgent);
assert.ok(!urgent.includes("Calm Cream"), urgent);
assert.strictEqual(buildUrgentAlert([batches[2]], today), "");

console.log("digest tests passed: daily digest, urgent alert, empty urgent");
