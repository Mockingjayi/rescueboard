(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.RescueLogic = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const BUCKETS = ["expired", "urgent", "soon", "watch", "monitor"];
  const BUCKET_LABELS = {
    expired: "Expired",
    urgent: "0 to 30 days",
    soon: "31 to 60 days",
    watch: "61 to 90 days",
    monitor: "Monitor"
  };
  const STATUSES = [
    "Needs review",
    "Move to front",
    "Return requested",
    "Returned",
    "Quarantined",
    "Disposed",
    "Monitor"
  ];
  const SALEABLE_STATUSES = ["Needs review", "Move to front", "Monitor"];
  const IN_PROGRESS_STATUSES = ["Move to front", "Return requested"];
  const RECOVERED_STATUSES = ["Returned"];
  const WRITTEN_OFF_STATUSES = ["Disposed"];

  function startOfDay(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function parseExpiry(value) {
    if (!value) return null;
    const text = String(value).trim();
    let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    match = text.match(/^(\d{4})-(\d{1,2})$/);
    if (match) return endOfMonth(Number(match[1]), Number(match[2]) - 1);
    match = text.match(/^(\d{1,2})[/-](\d{4})$/);
    if (match) return endOfMonth(Number(match[2]), Number(match[1]) - 1);
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : startOfDay(parsed);
  }

  function endOfMonth(year, monthIndex) {
    return new Date(year, monthIndex + 1, 0);
  }

  function toISODate(date) {
    const d = startOfDay(date);
    const pad = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function addDays(date, days) {
    const d = startOfDay(date);
    d.setDate(d.getDate() + Number(days || 0));
    return d;
  }

  function daysToExpiry(expiry, asOf) {
    const expiryDate = expiry instanceof Date ? startOfDay(expiry) : parseExpiry(expiry);
    if (!expiryDate) return null;
    const base = startOfDay(asOf || new Date());
    return Math.round((expiryDate - base) / 86400000);
  }

  function bucketForDays(days) {
    if (days === null || days === undefined || Number.isNaN(days)) return "monitor";
    if (days < 0) return "expired";
    if (days <= 30) return "urgent";
    if (days <= 60) return "soon";
    if (days <= 90) return "watch";
    return "monitor";
  }

  function valueAtRisk(batch) {
    const qty = Math.max(0, Number(batch.quantity) || 0);
    const cost = Math.max(0, Number(batch.unitCost) || 0);
    return qty * cost;
  }

  function enrich(batch, asOf) {
    const days = daysToExpiry(batch.expiryDate, asOf);
    return Object.assign({}, batch, {
      daysToExpiry: days,
      bucket: bucketForDays(days),
      valueAtRisk: valueAtRisk(batch)
    });
  }

  function bucketRank(bucket) {
    return BUCKETS.indexOf(bucket);
  }

  function compareFEFO(a, b) {
    const rankDiff = bucketRank(a.bucket) - bucketRank(b.bucket);
    if (rankDiff !== 0) return rankDiff;
    const dayDiff = (a.daysToExpiry ?? 9999) - (b.daysToExpiry ?? 9999);
    if (dayDiff !== 0) return dayDiff;
    return b.valueAtRisk - a.valueAtRisk;
  }

  function rescueScore(batch) {
    const urgency = { expired: 1000, urgent: 700, soon: 400, watch: 200, monitor: 0 }[batch.bucket] || 0;
    const dayPressure = batch.daysToExpiry === null ? 0 : Math.max(0, 90 - batch.daysToExpiry);
    const valuePressure = Math.min(300, Math.round(batch.valueAtRisk / 1000));
    return urgency + dayPressure + valuePressure;
  }

  function nextAction(batch) {
    if (batch.bucket === "expired") return "Quarantine now. Remove from saleable shelf and record photo evidence.";
    if (batch.status === "Return requested") return "Chase supplier reply. Confirm outcome before counting recovered value.";
    if (batch.bucket === "urgent") return "Move to front today and ask supplier about return or exchange.";
    if (batch.bucket === "soon") return "Check FEFO order and prepare supplier return draft.";
    if (batch.bucket === "watch") return "Add to weekly review and confirm shelf position.";
    return "Monitor. No action needed yet.";
  }

  function whyUrgent(batch) {
    if (batch.bucket === "expired") return "Expired " + Math.abs(batch.daysToExpiry) + " days ago. It must not stay saleable.";
    if (batch.daysToExpiry === 0) return "Expires today. Decide the rescue action now.";
    if (batch.bucket === "urgent") return "Only " + batch.daysToExpiry + " days left with high entered cost at risk.";
    if (batch.bucket === "soon") return batch.daysToExpiry + " days left. Supplier lead time can eat this window.";
    if (batch.bucket === "watch") return batch.daysToExpiry + " days left. Early action keeps options open.";
    return "More than 90 days left. Keep on monitor.";
  }

  function todaysFive(batches, asOf) {
    return batches
      .map((b) => enrich(b, asOf))
      .filter((b) => b.bucket !== "monitor")
      .filter((b) => !["Returned", "Disposed", "Quarantined"].includes(b.status))
      .sort((a, b) => rescueScore(b) - rescueScore(a) || compareFEFO(a, b))
      .slice(0, 5)
      .map((b) => Object.assign({}, b, { why: whyUrgent(b), nextAction: nextAction(b), score: rescueScore(b) }));
  }

  function moneyStates(batches, asOf) {
    const result = { atRisk: 0, inProgress: 0, confirmedRecovered: 0, writtenOff: 0 };
    batches.map((b) => enrich(b, asOf)).forEach((b) => {
      if (RECOVERED_STATUSES.includes(b.status) && b.outcomeConfirmed) {
        result.confirmedRecovered += b.valueAtRisk;
      } else if (WRITTEN_OFF_STATUSES.includes(b.status)) {
        result.writtenOff += b.valueAtRisk;
      } else if (IN_PROGRESS_STATUSES.includes(b.status)) {
        result.inProgress += b.valueAtRisk;
        result.atRisk += b.valueAtRisk;
      } else if (b.bucket !== "monitor" || b.status === "Quarantined") {
        result.atRisk += b.valueAtRisk;
      }
    });
    return result;
  }

  function bucketSummary(batches, asOf) {
    const summary = {};
    BUCKETS.forEach((bucket) => { summary[bucket] = { bucket, label: BUCKET_LABELS[bucket], count: 0, value: 0 }; });
    batches.map((b) => enrich(b, asOf)).forEach((b) => {
      summary[b.bucket].count += 1;
      summary[b.bucket].value += b.valueAtRisk;
    });
    return BUCKETS.map((bucket) => summary[bucket]);
  }

  function canSetStatus(batch, nextStatus, asOf) {
    const enriched = enrich(batch, asOf);
    if (enriched.bucket === "expired" && SALEABLE_STATUSES.includes(nextStatus)) {
      return { ok: false, reason: "Expired batches cannot return to a saleable state. Quarantine it instead." };
    }
    if (!STATUSES.includes(nextStatus)) return { ok: false, reason: "Unknown status." };
    return { ok: true, reason: "" };
  }

  function valueBySupplier(batches, asOf) {
    const map = new Map();
    batches.map((b) => enrich(b, asOf)).forEach((b) => {
      if (b.bucket === "monitor") return;
      const key = b.supplier || "Unknown supplier";
      map.set(key, (map.get(key) || 0) + b.valueAtRisk);
    });
    return Array.from(map.entries())
      .map(([supplier, value]) => ({ supplier, value }))
      .sort((a, b) => b.value - a.value);
  }

  function formatNGN(value) {
    return "NGN " + Math.round(Number(value) || 0).toLocaleString("en-NG");
  }

  return {
    BUCKETS, BUCKET_LABELS, STATUSES, SALEABLE_STATUSES,
    parseExpiry, toISODate, addDays, daysToExpiry, bucketForDays,
    valueAtRisk, enrich, compareFEFO, rescueScore, nextAction, whyUrgent,
    todaysFive, moneyStates, bucketSummary, canSetStatus, valueBySupplier, formatNGN
  };
});
