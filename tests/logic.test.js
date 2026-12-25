const assert = require("node:assert/strict");
const L = require("../js/logic.js");

const asOf = new Date(2026, 11, 25);
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log("ok: " + name); }

check("days to expiry", () => {
  assert.equal(L.daysToExpiry("2026-12-25", asOf), 0);
  assert.equal(L.daysToExpiry("2027-01-24", asOf), 30);
  assert.equal(L.daysToExpiry("2026-12-21", asOf), -4);
});

check("month year expiry uses end of month", () => {
  assert.equal(L.toISODate(L.parseExpiry("2027-02")), "2027-02-28");
  assert.equal(L.toISODate(L.parseExpiry("02/2028")), "2028-02-29");
  assert.equal(L.toISODate(L.parseExpiry("2024-02")), "2024-02-29");
  assert.equal(L.toISODate(L.parseExpiry("2100-02")), "2100-02-28");
  assert.equal(L.toISODate(L.parseExpiry("2026-12")), "2026-12-31");
  assert.equal(L.toISODate(L.parseExpiry("12/2026")), "2026-12-31");
  assert.equal(L.toISODate(L.parseExpiry("12-2027")), "2027-12-31");
});

check("buckets", () => {
  assert.equal(L.bucketForDays(-1), "expired");
  assert.equal(L.bucketForDays(0), "urgent");
  assert.equal(L.bucketForDays(30), "urgent");
  assert.equal(L.bucketForDays(31), "soon");
  assert.equal(L.bucketForDays(60), "soon");
  assert.equal(L.bucketForDays(61), "watch");
  assert.equal(L.bucketForDays(90), "watch");
  assert.equal(L.bucketForDays(91), "monitor");
});

check("value at risk handles zero and missing cost", () => {
  assert.equal(L.valueAtRisk({ quantity: 10, unitCost: 500 }), 5000);
  assert.equal(L.valueAtRisk({ quantity: 0, unitCost: 500 }), 0);
  assert.equal(L.valueAtRisk({ quantity: 5 }), 0);
});

const batches = [
  { id: "1", product: "A", batchCode: "A1", quantity: 10, unitCost: 1000, expiryDate: "2026-12-20", supplier: "S1", shelf: "A1", status: "Needs review" },
  { id: "2", product: "B", batchCode: "B1", quantity: 20, unitCost: 2000, expiryDate: "2027-01-10", supplier: "S1", shelf: "A1", status: "Needs review" },
  { id: "3", product: "C", batchCode: "C1", quantity: 5, unitCost: 1000, expiryDate: "2027-02-10", supplier: "S2", shelf: "B1", status: "Return requested" },
  { id: "4", product: "D", batchCode: "D1", quantity: 5, unitCost: 1000, expiryDate: "2027-06-10", supplier: "S2", shelf: "B1", status: "Monitor" },
  { id: "5", product: "E", batchCode: "E1", quantity: 2, unitCost: 3000, expiryDate: "2027-01-05", supplier: "S3", shelf: "C1", status: "Returned", outcomeConfirmed: true },
  { id: "6", product: "F", batchCode: "F1", quantity: 2, unitCost: 3000, expiryDate: "2026-12-01", supplier: "S3", shelf: "C1", status: "Disposed" }
];

check("todays five ranks expired and urgent first and excludes closed", () => {
  const five = L.todaysFive(batches, asOf);
  assert.equal(five[0].id, "1");
  assert.ok(five.some((b) => b.id === "2"));
  assert.ok(!five.some((b) => b.id === "5"));
  assert.ok(!five.some((b) => b.id === "6"));
  assert.ok(five[0].nextAction.includes("Quarantine"));
});

check("money states stay honest", () => {
  const money = L.moneyStates(batches, asOf);
  assert.equal(money.confirmedRecovered, 6000);
  assert.equal(money.writtenOff, 6000);
  assert.equal(money.inProgress, 5000);
  assert.equal(money.atRisk, 10000 + 40000 + 5000);
});

check("returned without confirmed outcome is not recovered", () => {
  const money = L.moneyStates([{ quantity: 1, unitCost: 9000, expiryDate: "2027-01-10", status: "Returned", outcomeConfirmed: false }], asOf);
  assert.equal(money.confirmedRecovered, 0);
});

check("expired quarantine rule blocks saleable states", () => {
  assert.equal(L.canSetStatus(batches[0], "Move to front", asOf).ok, false);
  assert.equal(L.canSetStatus(batches[0], "Monitor", asOf).ok, false);
  assert.equal(L.canSetStatus(batches[0], "Quarantined", asOf).ok, true);
  assert.equal(L.canSetStatus(batches[1], "Move to front", asOf).ok, true);
});

check("bucket summary and supplier value", () => {
  const summary = L.bucketSummary(batches, asOf);
  assert.equal(summary.find((s) => s.bucket === "expired").count, 2);
  const suppliers = L.valueBySupplier(batches, asOf);
  assert.equal(suppliers[0].supplier, "S1");
});

console.log(passed + " logic tests passed.");
