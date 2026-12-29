(function () {
  "use strict";
  const L = window.RescueLogic;
  const STORAGE_KEY = "rescueboard-v2";
  const LEGACY_STORAGE_KEY = "rescueboard-v1";
  const SYNC_SESSION_KEY = "rescueboard-sync-session-v1";
  const SYNC_LOCAL_KEY = "rescueboard-sync-v1";
  let syncConnection = loadSyncConnection();
  let syncPushTimer = null;
  let syncBusy = false;
  let memoryState = null;
  let storageBlocked = false;
  const today = new Date();
  let state = loadState();
  let selectedId = null;
  let deferredInstall = null;
  let lastFocused = null;
  let currentView = "dashboard";
  const VIEWS = {
    dashboard: { eyebrow: "Dashboard", title: "Stock at risk, with a next action for every batch." },
    batches: { eyebrow: "Batches", title: "Every batch, filtered to the work in front of you." },
    board: { eyebrow: "Action Board", title: "Rescue work by status, ready to move." },
    suppliers: { eyebrow: "Suppliers", title: "Where supplier value is sitting, and what happened last." },
    data: { eyebrow: "Data", title: "Add, import, export, and know where data lives." }
  };
  const VIEW_ALIASES = { overview: "dashboard", today: "dashboard", shelves: "dashboard", insights: "suppliers", "add-batch": "data" };

  const el = (id) => document.getElementById(id);
  const money = (value) => L.formatNGN(value);
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

  function demoBatches() {
    if (!Array.isArray(window.RESCUE_DEMO_BATCHES) || window.RESCUE_DEMO_BATCHES.length === 0) {
      throw new Error("Synthetic demo data is missing.");
    }
    return window.RESCUE_DEMO_BATCHES.map((batch) => {
      const expiry = L.addDays(today, batch.expiryOffsetDays);
      const due = L.addDays(today, batch.dueOffsetDays || 0);
      const copy = Object.assign({}, batch, {
        expiryDate: L.toISODate(expiry),
        dueDate: L.toISODate(due)
      });
      delete copy.expiryOffsetDays;
      delete copy.dueOffsetDays;
      return copy;
    });
  }

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      storageBlocked = true;
      console.warn("Browser storage is blocked. Using in memory demo state.", error);
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch (error) {
      storageBlocked = true;
      console.warn("Browser storage is blocked. Keeping demo state in memory only.", error);
      return false;
    }
  }

  function isValidBatch(batch) {
    if (!batch || typeof batch !== "object") return false;
    const requiredText = ["id", "product", "batchCode", "expiryDate", "supplier", "shelf", "status"];
    if (!requiredText.every((field) => typeof batch[field] === "string" && batch[field].trim() !== "")) return false;
    if (!Number.isFinite(Number(batch.quantity)) || Number(batch.quantity) < 0) return false;
    if (!Number.isFinite(Number(batch.unitCost)) || Number(batch.unitCost) < 0) return false;
    try {
      const expiry = L.parseExpiry(batch.expiryDate);
      if (!expiry || Number.isNaN(expiry.getTime())) return false;
    } catch (error) {
      return false;
    }
    return true;
  }

  function normalizeBatch(batch) {
    return Object.assign({}, batch, {
      quantity: Number(batch.quantity),
      unitCost: Number(batch.unitCost),
      owner: typeof batch.owner === "string" && batch.owner.trim() ? batch.owner : "Owner",
      dueDate: typeof batch.dueDate === "string" && batch.dueDate ? batch.dueDate : batch.expiryDate,
      outcomeConfirmed: Boolean(batch.outcomeConfirmed),
      draftState: typeof batch.draftState === "string" ? batch.draftState : "None",
      notes: typeof batch.notes === "string" ? batch.notes : ""
    });
  }

  function normalizeState(saved) {
    if (!saved || !Array.isArray(saved.batches)) return null;
    const batches = saved.batches.filter(isValidBatch).map(normalizeBatch);
    if (batches.length === 0) return null;
    const activity = Array.isArray(saved.activity)
      ? saved.activity.filter((item) => item && typeof item.text === "string").map((item) => ({
          at: typeof item.at === "string" ? item.at : new Date().toISOString(),
          text: item.text
        })).slice(0, 80)
      : [];
    return { batches, activity };
  }

  function freshDemoState(message) {
    return {
      batches: demoBatches(),
      activity: [{ at: new Date().toISOString(), text: message || "Synthetic demo loaded with 48 batches." }]
    };
  }

  function loadState() {
    if (memoryState) return memoryState;
    try {
      const saved = normalizeState(JSON.parse(safeStorageGet(STORAGE_KEY) || "null"))
        || normalizeState(JSON.parse(safeStorageGet(LEGACY_STORAGE_KEY) || "null"));
      if (saved) {
        memoryState = saved;
        return saved;
      }
    } catch (error) {
      console.warn("Saved demo could not be read. Loading synthetic demo.", error);
    }
    try {
      memoryState = freshDemoState();
    } catch (error) {
      console.error("Synthetic demo data failed to load.", error);
      memoryState = { batches: [], activity: [], loadError: error.message || "Synthetic demo data is missing." };
    }
    return memoryState;
  }

  function saveState() {
    memoryState = state;
    safeStorageSet(STORAGE_KEY, JSON.stringify(state));
  }

  function logActivity(text) {
    state.activity.unshift({ at: new Date().toISOString(), text });
    state.activity = state.activity.slice(0, 80);
  }


  function readSyncConnection(storage, storageKey, remember) {
    try {
      const saved = JSON.parse(storage.getItem(storageKey) || "null");
      if (saved && typeof saved.url === "string" && saved.url && typeof saved.key === "string" && saved.key) {
        return { url: saved.url, key: saved.key, remember };
      }
    } catch (error) {
      console.warn("Saved sync connection could not be read.", error);
    }
    return null;
  }

  function loadSyncConnection() {
    return readSyncConnection(window.localStorage, SYNC_LOCAL_KEY, true)
      || readSyncConnection(window.sessionStorage, SYNC_SESSION_KEY, false);
  }

  function storeSyncConnection() {
    try {
      if (syncConnection && syncConnection.remember) {
        window.localStorage.setItem(SYNC_LOCAL_KEY, JSON.stringify(syncConnection));
        window.sessionStorage.removeItem(SYNC_SESSION_KEY);
      } else if (syncConnection) {
        window.sessionStorage.setItem(SYNC_SESSION_KEY, JSON.stringify(syncConnection));
        window.localStorage.removeItem(SYNC_LOCAL_KEY);
      } else {
        window.localStorage.removeItem(SYNC_LOCAL_KEY);
        window.sessionStorage.removeItem(SYNC_SESSION_KEY);
      }
    } catch (error) {
      console.warn("Browser storage is blocked. Keeping sync connection in memory only.", error);
    }
  }

  function connectionModeText() {
    return syncConnection && syncConnection.remember ? "Saved on this device." : "Session only, not saved.";
  }

  function setSyncStatus(text) {
    const node = el("syncStatus");
    if (node) node.textContent = text;
  }

  function renderSyncPanel() {
    const urlInput = el("syncUrl");
    const keyInput = el("syncKey");
    if (!urlInput || !keyInput) return;
    if (syncConnection) {
      urlInput.value = syncConnection.url;
      keyInput.value = syncConnection.key;
    }
    const rememberInput = el("syncRemember");
    if (rememberInput) rememberInput.checked = syncConnection ? Boolean(syncConnection.remember) : true;
  }

  async function syncRequest(method, payload) {
    if (!syncConnection) throw new Error("No shared Sheet connected.");
    if (method === "GET") {
      const sep = syncConnection.url.includes("?") ? "&" : "?";
      const response = await fetch(syncConnection.url + sep + "key=" + encodeURIComponent(syncConnection.key));
      return response.json();
    }
    const response = await fetch(syncConnection.url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.assign({ key: syncConnection.key }, payload))
    });
    return response.json();
  }

  async function pullFromSheet(reason) {
    if (!syncConnection || syncBusy) return false;
    syncBusy = true;
    setSyncStatus("Pulling batches from shared Sheet...");
    try {
      const data = await syncRequest("GET");
      if (!data || data.ok !== true || !Array.isArray(data.batches)) throw new Error((data && data.error) || "Sheet returned no batches.");
      const next = normalizeState({ batches: data.batches, activity: data.activity });
      if (!next) throw new Error("Sheet batches did not pass validation.");
      state = next;
      memoryState = state;
      render();
      setSyncStatus("Connected. Pulled " + state.batches.length + " batches from shared Sheet" + (reason ? " (" + reason + ")" : "") + ". " + connectionModeText());
      return true;
    } catch (error) {
      console.warn("Sheet pull failed. Keeping local data.", error);
      setSyncStatus("Pull failed: " + error.message + " Showing local data on this device.");
      return false;
    } finally {
      syncBusy = false;
    }
  }

  async function pushToSheet(reason) {
    if (!syncConnection) return false;
    if (syncBusy) { schedulePush(reason); return false; }
    syncBusy = true;
    setSyncStatus("Pushing batches to shared Sheet...");
    try {
      const data = await syncRequest("POST", { action: "replaceAll", batches: state.batches, activity: state.activity });
      if (!data || data.ok !== true) throw new Error((data && data.error) || "Sheet rejected the push.");
      setSyncStatus("Connected. Pushed " + state.batches.length + " batches to shared Sheet" + (reason ? " (" + reason + ")" : "") + ". " + connectionModeText());
      return true;
    } catch (error) {
      console.warn("Sheet push failed.", error);
      setSyncStatus("Push failed: " + error.message + " Changes are saved on this device only for now.");
      return false;
    } finally {
      syncBusy = false;
    }
  }

  function schedulePush(reason) {
    if (!syncConnection) return;
    window.clearTimeout(syncPushTimer);
    syncPushTimer = window.setTimeout(() => { pushToSheet(reason || "update"); }, 700);
  }

  function bindSyncEvents() {
    const save = el("syncSave");
    if (!save) return;
    renderSyncPanel();
    if (syncConnection) setSyncStatus("Connected. " + connectionModeText() + " Pulling latest batches...");
    save.addEventListener("click", async () => {
      const url = el("syncUrl").value.trim();
      const key = el("syncKey").value.trim();
      if (!url || !key) { setSyncStatus("Paste both the Apps Script URL and the sync key first."); return; }
      const rememberInput = el("syncRemember");
      syncConnection = { url, key, remember: rememberInput ? rememberInput.checked : true };
      storeSyncConnection();
      const ok = await pullFromSheet(syncConnection.remember ? "saved connection" : "session connection");
      if (!ok) setSyncStatus("Connected, but pull failed. Check the URL, key, and Apps Script deployment, then Pull again. " + connectionModeText());
    });
    el("syncPull").addEventListener("click", () => pullFromSheet("manual pull"));
    el("syncPush").addEventListener("click", () => pushToSheet("manual push"));
    el("syncDisconnect").addEventListener("click", () => {
      syncConnection = null;
      window.clearTimeout(syncPushTimer);
      storeSyncConnection();
      el("syncUrl").value = "";
      el("syncKey").value = "";
      setSyncStatus("Disconnected. Saved and session connections cleared. Demo mode on this device. The shared Sheet was not changed.");
    });
  }

  function enrichedBatches() {
    return state.batches.map((b) => L.enrich(b, today)).sort(L.compareFEFO);
  }

  function currentHash() {
    try {
      return window.location.hash || "";
    } catch (error) {
      return "";
    }
  }

  function updateHash(next, replace) {
    const target = "#" + next;
    if (currentHash() === target) return;
    try {
      if (replace) window.history.replaceState(null, "", target);
      else window.history.pushState(null, "", target);
      return;
    } catch (error) {
      console.warn("History update blocked. Trying hash fallback.", error);
    }
    try {
      window.location.hash = next;
    } catch (error) {
      console.warn("Hash update blocked. View still switched in memory.", error);
    }
  }

  function safeScrollToTop() {
    try {
      const workspace = document.querySelector(".workspace");
      if (workspace) workspace.scrollTop = 0;
      window.scrollTo(0, 0);
    } catch (error) {
      console.warn("Scroll reset blocked.", error);
    }
  }

  function safeScrollIntoView(node, options) {
    try {
      if (node && node.scrollIntoView) node.scrollIntoView(options);
    } catch (error) {
      console.warn("Scroll into view blocked.", error);
    }
  }

  function viewFromHash() {
    const raw = currentHash().replace(/^#/, "").split("?")[0];
    if (VIEWS[raw]) return raw;
    return VIEW_ALIASES[raw] || "dashboard";
  }

  function showView(view, options) {
    const next = VIEWS[view] ? view : "dashboard";
    const opts = options || {};
    currentView = next;
    document.querySelectorAll("[data-view-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.viewPanel !== next;
    });
    document.querySelectorAll("[data-nav]").forEach((link) => {
      const active = link.dataset.nav === next;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    el("viewEyebrow").textContent = VIEWS[next].eyebrow;
    el("viewTitle").textContent = VIEWS[next].title;
    document.title = "RescueBoard: " + VIEWS[next].eyebrow;
    if (opts.updateHash !== false) updateHash(next, Boolean(opts.replaceHash));
    if (opts.scroll !== false) safeScrollToTop();
  }

  function renderLoadError() {
    if (syncConnection) {
      pullFromSheet("on load").catch((error) => console.warn("Initial sheet pull failed.", error));
    }
    const label = el("asOfLabel");
    if (label) label.textContent = "Demo data could not load. Use Reset demo to restore the synthetic batches.";
    const stats = el("overviewStats");
    if (stats) {
      stats.innerHTML = `<div class="panel" role="alert"><h2>Demo data could not load</h2><p>${escapeHtml(state.loadError || "Synthetic demo data is missing.")}</p><button class="button primary" type="button" id="fallbackReset">Reset demo</button></div>`;
      const button = el("fallbackReset");
      if (button) button.addEventListener("click", () => {
        try {
          state = freshDemoState("Synthetic demo reset after a load error.");
          memoryState = state;
          render();
          showView("dashboard", { replaceHash: true, scroll: false });
        } catch (error) {
          if (label) label.textContent = "Demo data still could not load. Please reopen the preview.";
          console.error(error);
        }
      });
    }
    const count = el("batchCount");
    if (count) count.textContent = "No batches loaded.";
  }

  function render() {
    if (state.loadError || !Array.isArray(state.batches) || state.batches.length === 0) {
      renderLoadError();
      return;
    }
    renderOverview();
    renderRadar();
    renderShelves();
    renderTodaysFive();
    renderBoard();
    renderFilters();
    renderBatchList();
    renderSupplierChart();
    renderActivity();
    saveState();
  }

  function setFilters(values, navigate) {
    if (values.bucket !== undefined) el("bucketFilter").value = values.bucket;
    if (values.shelf !== undefined) el("shelfFilter").value = values.shelf;
    if (values.status !== undefined) el("statusFilter").value = values.status;
    if (values.supplier !== undefined) el("supplierFilter").value = values.supplier;
    if (values.query !== undefined) el("searchInput").value = values.query;
    renderBatchList();
    renderShelves();
    renderRadar();
    renderSupplierChart();
    if (navigate !== false) showView("batches");
  }

  function jumpToBatches(values) {
    setFilters(Object.assign({ bucket: "", shelf: "", status: "", supplier: "", query: "" }, values), true);
  }

  function clearAllFilters(navigate) {
    setFilters({ bucket: "", shelf: "", status: "", supplier: "", query: "" }, navigate);
  }

  function renderOverview() {
    const batches = enrichedBatches();
    const summary = L.bucketSummary(state.batches, today);
    const moneyStates = L.moneyStates(state.batches, today);
    const urgent = summary.find((s) => s.bucket === "urgent");
    const expired = summary.find((s) => s.bucket === "expired");
    const overdue = batches.filter((b) => b.dueDate && L.daysToExpiry(b.dueDate, today) < 0 && !["Returned", "Disposed", "Quarantined"].includes(b.status)).length;
    const demoPill = document.querySelector(".demo-pill");
    if (demoPill) demoPill.textContent = batches.length + (syncConnection ? " batches, shared Sheet connected" : " synthetic batches");
    el("asOfLabel").textContent = "As of " + today.toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + ". Synthetic demo. Entered cost only.";
    const kpis = [
      ["Value at risk", money(moneyStates.atRisk), "Expired plus next 90 days. Excludes confirmed recovered and written off.", "", "clear"],
      ["Urgent: 0 to 30 days", urgent.count + " batches", money(urgent.value) + " needs action this month.", "warn", "urgent"],
      ["Expired", expired.count + " batches", money(expired.value) + " must be quarantined.", "danger", "expired"],
      ["Actions overdue", overdue, "Open actions past their due date. Tap for Todays 5.", "", "today"],
      ["Total batches", batches.length, "Synthetic records stored in this browser.", "", "clear"]
    ];
    el("overviewStats").innerHTML = kpis.map(([label, value, note, tone, action]) =>
      `<button class="kpi ${tone}" type="button" data-kpi="${action}" aria-label="${label}: ${value}. ${note}"><span class="kpi-label">${label}</span><strong>${value}</strong><span class="kpi-note">${note}</span></button>`
    ).join("");
    el("overviewStats").querySelectorAll("[data-kpi]").forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.dataset.kpi;
        if (action === "today") { showView("dashboard", { scroll: false }); safeScrollIntoView(el("today"), { behavior: "smooth", block: "center" }); return; }
        if (action === "clear") { clearAllFilters(true); return; }
        jumpToBatches({ bucket: action });
      });
    });
    const moneyItems = [
      ["At risk", moneyStates.atRisk, "Still needs a rescue outcome.", "", "clear"],
      ["In progress", moneyStates.inProgress, "Move to front or return requested. Not recovered yet.", "", "board"],
      ["Confirmed recovered", moneyStates.confirmedRecovered, "Only confirmed sale or supplier credit counts.", "recovered", "Returned"],
      ["Written off", moneyStates.writtenOff, "Disposed value. Never counted as recovered.", "", "Disposed"]
    ];
    el("moneyStates").innerHTML = moneyItems.map(([label, value, note, tone, action]) =>
      `<button class="money-item ${tone}" type="button" data-money="${action}"><span>${label}</span><strong>${money(value)}</strong><small>${note}</small></button>`
    ).join("");
    el("moneyStates").querySelectorAll("[data-money]").forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.dataset.money;
        if (action === "board") { showView("board"); return; }
        if (action === "clear") { clearAllFilters(true); return; }
        jumpToBatches({ status: action });
      });
    });
  }

  function renderRadar() {
    const summary = L.bucketSummary(state.batches, today);
    const maxValue = Math.max(1, ...summary.map((item) => item.value));
    const active = el("bucketFilter") ? el("bucketFilter").value : "";
    el("radar").innerHTML = summary.map((item) => `
      <button class="radar-card ${active === item.bucket ? "active" : ""}" type="button" data-bucket="${item.bucket}" aria-pressed="${active === item.bucket}">
        <span class="radar-label"><i class="dot ${item.bucket}"></i>${item.label}</span>
        <span class="radar-count">${item.count} <small>batches</small></span>
        <span class="radar-value">${money(item.value)}</span>
        <span class="radar-bar"><span class="radar-fill fill-${item.bucket}" style="display:block;width:${Math.max(3, Math.round(item.value / maxValue * 100))}%"></span></span>
      </button>`).join("");
    el("radar").querySelectorAll("[data-bucket]").forEach((button) => {
      button.addEventListener("click", () => {
        jumpToBatches({ bucket: button.dataset.bucket });
      });
    });
  }

  function renderShelves() {
    const groups = new Map();
    enrichedBatches().forEach((batch) => {
      const shelf = batch.shelf || "Unassigned";
      if (!groups.has(shelf)) groups.set(shelf, []);
      groups.get(shelf).push(batch);
    });
    const active = el("shelfFilter") ? el("shelfFilter").value : "";
    el("shelfRadar").innerHTML = Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([shelf, batches]) => {
      const worst = batches.slice().sort(L.compareFEFO)[0];
      const value = batches.filter((b) => b.bucket !== "monitor").reduce((sum, b) => sum + b.valueAtRisk, 0);
      return `<button class="shelf-tile bucket-${worst.bucket} ${active === shelf ? "active" : ""}" type="button" data-shelf="${escapeHtml(shelf)}" aria-pressed="${active === shelf}" aria-label="${escapeHtml(shelf)}: ${batches.length} batches, worst bucket ${L.BUCKET_LABELS[worst.bucket]}, ${money(value)} at risk">
        <span class="shelf-code">${escapeHtml(shelf)}</span>
        <span class="shelf-meta">${batches.length} batches<br>Worst: ${L.BUCKET_LABELS[worst.bucket]}</span>
        <span class="shelf-value">${money(value)}</span>
      </button>`;
    }).join("");
    el("shelfRadar").querySelectorAll("[data-shelf]").forEach((button) => {
      button.addEventListener("click", () => {
        jumpToBatches({ shelf: button.dataset.shelf });
      });
    });
  }

  function batchMeta(batch) {
    return `${escapeHtml(batch.batchCode)}: ${escapeHtml(batch.shelf)}: ${escapeHtml(batch.supplier)}: ${batch.daysToExpiry} days: ${money(batch.valueAtRisk)}`;
  }

  function renderTodaysFive() {
    const five = L.todaysFive(state.batches, today);
    el("todaysFive").innerHTML = five.length ? five.map((batch, index) => `
      <button class="today-row ${batch.bucket}-row" type="button" data-open="${batch.id}" aria-label="Open ${escapeHtml(batch.product)}">
        <span class="rank">${index + 1}</span>
        <span class="today-main">
          <span class="today-title"><strong>${escapeHtml(batch.product)}</strong><span class="pill ${batch.bucket}">${L.BUCKET_LABELS[batch.bucket]}</span></span>
          <span class="today-meta" style="display:block">${escapeHtml(batch.batchCode)} · ${escapeHtml(batch.shelf)} · ${escapeHtml(batch.supplier)} · ${batch.daysToExpiry} days left · Qty ${batch.quantity}</span>
          <span class="today-why" style="display:block"><strong>${escapeHtml(batch.why)}</strong> ${escapeHtml(batch.nextAction)}</span>
        </span>
        <span class="today-value"><strong>${money(batch.valueAtRisk)}</strong><span>entered cost</span></span>
        <span class="chevron" aria-hidden="true">›</span>
      </button>`).join("") : "<p class=\"empty-state\">No urgent rescue jobs. Reset the demo or import batches.</p>";
    bindOpenButtons(el("todaysFive"));
  }

  function renderBoard() {
    const batches = enrichedBatches();
    el("actionBoard").innerHTML = L.STATUSES.map((status) => {
      const items = batches.filter((b) => b.status === status);
      return `<article class="board-column">
        <button class="board-head" type="button" data-status-filter="${escapeHtml(status)}" aria-label="Filter batches by ${escapeHtml(status)}"><span>${status}</span><span class="board-count">${items.length}</span></button>
        ${items.slice(0, 8).map((batch) => `
          <button class="mini-card" type="button" data-open="${batch.id}" aria-label="Open ${escapeHtml(batch.product)}">
            <strong>${escapeHtml(batch.product)}</strong>
            <span class="meta">${escapeHtml(batch.batchCode)} · ${escapeHtml(batch.shelf)} · ${batch.daysToExpiry} days</span>
            <span class="mini-foot"><span class="pill ${batch.bucket}">${L.BUCKET_LABELS[batch.bucket]}</span><span class="mini-value">${money(batch.valueAtRisk)}</span></span>
          </button>`).join("") || "<p class=\"board-empty\">No batches.</p>"}
        ${items.length > 8 ? `<p class="board-more">Plus ${items.length - 8} more. Tap the column head to see all.</p>` : ""}
      </article>`;
    }).join("");
    bindOpenButtons(el("actionBoard"));
    el("actionBoard").querySelectorAll("[data-status-filter]").forEach((button) => {
      button.addEventListener("click", () => jumpToBatches({ status: button.dataset.statusFilter }));
    });
  }

  function renderFilters() {
    const shelfValue = el("shelfFilter").value;
    const statusValue = el("statusFilter").value;
    const supplierValue = el("supplierFilter").value;
    const shelves = Array.from(new Set(state.batches.map((b) => b.shelf).filter(Boolean))).sort();
    const suppliers = Array.from(new Set(state.batches.map((b) => b.supplier).filter(Boolean))).sort();
    el("shelfFilter").innerHTML = "<option value=\"\">All shelves</option>" + shelves.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
    el("statusFilter").innerHTML = "<option value=\"\">All statuses</option>" + L.STATUSES.map((s) => `<option value="${s}">${s}</option>`).join("");
    el("supplierFilter").innerHTML = "<option value=\"\">All suppliers</option>" + suppliers.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
    el("shelfFilter").value = shelves.includes(shelfValue) ? shelfValue : "";
    el("statusFilter").value = L.STATUSES.includes(statusValue) ? statusValue : "";
    el("supplierFilter").value = suppliers.includes(supplierValue) ? supplierValue : "";
  }

  function filteredBatches() {
    const query = el("searchInput").value.trim().toLowerCase();
    const bucket = el("bucketFilter").value;
    const shelf = el("shelfFilter").value;
    const status = el("statusFilter").value;
    const supplier = el("supplierFilter").value;
    return enrichedBatches().filter((batch) => {
      const haystack = [batch.product, batch.batchCode, batch.supplier, batch.shelf, batch.owner].join(" ").toLowerCase();
      return (!query || haystack.includes(query))
        && (!bucket || batch.bucket === bucket)
        && (!shelf || batch.shelf === shelf)
        && (!status || batch.status === status)
        && (!supplier || batch.supplier === supplier);
    });
  }

  function renderBatchList() {
    const batches = filteredBatches();
    el("batchCount").textContent = batches.length + " shown from " + state.batches.length + " batches. Tap any row for detail and actions.";
    const chips = [];
    if (el("searchInput").value.trim()) chips.push("Search: " + el("searchInput").value.trim());
    if (el("bucketFilter").value) chips.push(L.BUCKET_LABELS[el("bucketFilter").value]);
    if (el("shelfFilter").value) chips.push(el("shelfFilter").value);
    if (el("statusFilter").value) chips.push(el("statusFilter").value);
    if (el("supplierFilter").value) chips.push(el("supplierFilter").value);
    el("activeFilters").innerHTML = chips.length
      ? chips.map((chip) => `<span class="filter-chip">${escapeHtml(chip)}</span>`).join("")
      : "<span class=\"filter-chip\" style=\"background:var(--monitor-soft);color:var(--muted)\">No filters</span>";
    if (!batches.length) {
      el("batchList").innerHTML = "<p class=\"empty-state\">No batches match these filters. Clear filters to see all batches.</p>";
      return;
    }
    const head = `<div class="batch-head" role="row"><span>Product</span><span>Expiry</span><span>Shelf</span><span>Supplier</span><span>Qty</span><span style="text-align:right">Value</span><span>Status</span><span></span></div>`;
    el("batchList").innerHTML = head + batches.map((batch) => `
      <button class="batch-row" type="button" data-open="${batch.id}" aria-label="Open ${escapeHtml(batch.product)}, ${L.BUCKET_LABELS[batch.bucket]}, ${money(batch.valueAtRisk)}">
        <span class="batch-product"><strong>${escapeHtml(batch.product)}</strong><span class="batch-sub">Batch ${escapeHtml(batch.batchCode)} · Owner ${escapeHtml(batch.owner || "Unassigned")}</span></span>
        <span class="batch-cell"><strong>${batch.daysToExpiry} days</strong><span>${escapeHtml(batch.expiryDate)}</span></span>
        <span class="batch-cell"><strong>${escapeHtml(batch.shelf)}</strong><span class="pill ${batch.bucket}">${L.BUCKET_LABELS[batch.bucket]}</span></span>
        <span class="batch-cell">${escapeHtml(batch.supplier)}</span>
        <span class="batch-cell">${batch.quantity}</span>
        <span class="batch-value">${money(batch.valueAtRisk)}<span>unit ${money(batch.unitCost)}</span></span>
        <span class="batch-cell"><span class="pill status-pill">${escapeHtml(batch.status)}</span></span>
        <span class="batch-mobile-meta"><span class="pill ${batch.bucket}">${L.BUCKET_LABELS[batch.bucket]}</span><span>${batch.daysToExpiry} days · ${escapeHtml(batch.shelf)} · ${escapeHtml(batch.supplier)} · Qty ${batch.quantity}</span><span>${escapeHtml(batch.status)}</span></span>
        <span class="chevron" aria-hidden="true">›</span>
      </button>`).join("");
    bindOpenButtons(el("batchList"));
  }

  function renderSupplierChart() {
    const rows = L.valueBySupplier(state.batches, today);
    const max = Math.max(1, ...rows.map((r) => r.value));
    const active = el("supplierFilter") ? el("supplierFilter").value : "";
    el("supplierChart").innerHTML = rows.length ? rows.map((row) => `
      <button class="bar-row ${active === row.supplier ? "active" : ""}" type="button" data-supplier="${escapeHtml(row.supplier)}" aria-pressed="${active === row.supplier}" aria-label="Filter by ${escapeHtml(row.supplier)}">
        <span class="bar-name">${escapeHtml(row.supplier)}</span>
        <span class="bar-track"><span class="bar-fill" style="display:block;width:${Math.max(2, Math.round(row.value / max * 100))}%"></span></span>
        <span class="bar-value">${money(row.value)}</span>
      </button>`).join("") : "<p class=\"muted\">No supplier value at risk.</p>";
    el("supplierChart").querySelectorAll("[data-supplier]").forEach((button) => {
      button.addEventListener("click", () => {
        jumpToBatches({ supplier: button.dataset.supplier });
      });
    });
  }

  function renderActivity() {
    el("activityLog").innerHTML = state.activity.length ? state.activity.slice(0, 14).map((item) => `
      <div class="activity-item">
        <span class="activity-dot" aria-hidden="true"></span>
        <div><p>${escapeHtml(item.text)}</p><time>${new Date(item.at).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</time></div>
      </div>`).join("") : "<p class=\"muted\">No activity yet.</p>";
  }

  function bindOpenButtons(container) {
    container.querySelectorAll("[data-open]").forEach((button) => {
      button.addEventListener("click", () => openDetail(button.dataset.open));
    });
  }

  function supplierDraft(batch) {
    return [
      "Good day " + batch.supplier + " team,",
      "",
      "Please advise on return or exchange options for the batch below. It is approaching expiry and we want to act early.",
      "",
      "Product: " + batch.product,
      "Batch: " + batch.batchCode,
      "Quantity: " + batch.quantity,
      "Expiry date: " + batch.expiryDate,
      "Entered cost at risk: " + money(batch.valueAtRisk),
      "Shelf location: " + batch.shelf,
      "",
      "Please confirm your return conditions, required proof, and the best next step. We will not send stock until you confirm.",
      "",
      "Thank you.",
      "Pharmacy team"
    ].join("\n");
  }

  function closeDetail() {
    const overlay = el("detailOverlay");
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    document.body.classList.remove("drawer-open");
    selectedId = null;
    if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
    lastFocused = null;
  }

  function openDetail(id) {
    const raw = state.batches.find((b) => b.id === id);
    if (!raw) return;
    const overlay = el("detailOverlay");
    if (overlay.hidden) lastFocused = document.activeElement;
    selectedId = id;
    const batch = L.enrich(raw, today);
    const draft = raw.supplierDraft || supplierDraft(batch);
    el("detailContent").innerHTML = `
      <div class="drawer-head">
        <div>
          <div class="drawer-kicker"><span class="pill ${batch.bucket}">${L.BUCKET_LABELS[batch.bucket]}</span><span class="pill status-pill">${escapeHtml(batch.status)}</span></div>
          <h2 id="detailTitle">${escapeHtml(batch.product)}</h2>
          <p class="meta">Batch ${escapeHtml(batch.batchCode)} · ${escapeHtml(batch.shelf)} · ${escapeHtml(batch.supplier)}</p>
        </div>
        <button class="icon-button" type="button" data-close-detail aria-label="Close batch detail">×</button>
      </div>
      <div class="drawer-body">
        <div class="detail-grid">
          <div><span>Days left</span><strong>${batch.daysToExpiry}</strong></div>
          <div><span>Expiry</span><strong>${escapeHtml(batch.expiryDate)}</strong></div>
          <div><span>Quantity</span><strong>${batch.quantity}</strong></div>
          <div><span>Unit cost</span><strong>${money(batch.unitCost)}</strong></div>
          <div><span>Value at risk</span><strong>${money(batch.valueAtRisk)}</strong></div>
          <div><span>Owner</span><strong>${escapeHtml(batch.owner || "Unassigned")}</strong></div>
          <div><span>Due date</span><strong>${escapeHtml(batch.dueDate || "Not set")}</strong></div>
          <div><span>Draft state</span><strong>${escapeHtml(raw.draftState || "None")}</strong></div>
        </div>
        <div class="callout">
          <p class="why">${escapeHtml(L.whyUrgent(batch))}</p>
          <p class="next">${escapeHtml(L.nextAction(batch))}</p>
        </div>
        <div class="drawer-section">
          <h3>Update action</h3>
          <p class="muted">Choose the next rescue state. Changes save on this device and appear in Activity.</p>
          <div class="status-actions" id="statusButtons">
            ${L.STATUSES.map((status) => {
              const check = L.canSetStatus(raw, status, today);
              return `<button class="button small ${status === batch.status ? "primary" : "ghost"}" type="button" data-status="${status}" ${check.ok ? "" : "disabled"} title="${escapeHtml(check.reason)}">${status}</button>`;
            }).join("")}
          </div>
          ${batch.bucket === "expired" ? "<p class=\"muted\" style=\"margin-top:10px\"><strong>Hard rule:</strong> expired batches cannot return to Needs review, Move to front, or Monitor. Quarantine is the path.</p>" : ""}
        </div>
        <div class="drawer-section">
          <h3>Recovered value check</h3>
          <p class="muted">Only count recovered money after a confirmed sale or supplier credit.</p>
          <label style="margin-top:10px"><span>Outcome confirmed</span>
            <select id="outcomeConfirmed">
              <option value="false" ${raw.outcomeConfirmed ? "" : "selected"}>No. Do not count recovered value.</option>
              <option value="true" ${raw.outcomeConfirmed ? "selected" : ""}>Yes. Sale or supplier credit confirmed.</option>
            </select>
          </label>
        </div>
        <div class="drawer-section">
          <div class="draft-meta">
            <div><h3>Supplier return draft</h3><p class="muted">Editable template. Human approval is required before sending anywhere.</p></div>
            <span class="panel-tag">${escapeHtml(raw.draftState || "None")}</span>
          </div>
          <div class="draft-box"><textarea id="draftText" aria-label="Supplier return draft">${escapeHtml(draft)}</textarea></div>
          <div class="button-row">
            <button class="button small primary" type="button" id="approveDraft">Approve draft</button>
            <button class="button small ghost" type="button" id="saveDraft">Save draft</button>
            <button class="button small ghost" type="button" id="copyDraft">Copy draft</button>
          </div>
          <p id="detailMessage" class="muted" role="status"></p>
        </div>
      </div>
      <div class="drawer-foot">
        <button class="button ghost" type="button" data-close-detail>Close</button>
      </div>`;
    overlay.hidden = false;
    document.body.classList.add("drawer-open");
    overlay.querySelectorAll("[data-close-detail]").forEach((button) => {
      button.addEventListener("click", closeDetail);
    });
    const closeButton = overlay.querySelector(".icon-button[data-close-detail]");
    if (closeButton) closeButton.focus();

    el("statusButtons").querySelectorAll("[data-status]").forEach((button) => {
      button.addEventListener("click", () => updateStatus(button.dataset.status));
    });
    el("outcomeConfirmed").addEventListener("change", (event) => {
      raw.outcomeConfirmed = event.target.value === "true";
      logActivity(batch.product + " outcome confirmed set to " + (raw.outcomeConfirmed ? "yes" : "no") + ".");
      render();
      schedulePush("outcome update");
      const message = el("detailMessage");
      if (message) message.textContent = "Outcome saved. Money states updated.";
    });
    el("saveDraft").addEventListener("click", () => {
      raw.supplierDraft = el("draftText").value;
      raw.draftState = "Draft saved";
      logActivity("Supplier draft saved for " + batch.product + ".");
      render();
      schedulePush("draft saved");
      openDetail(id);
      el("detailMessage").textContent = "Draft saved on this device.";
    });
    el("approveDraft").addEventListener("click", () => {
      raw.supplierDraft = el("draftText").value;
      raw.draftState = "Approved by human";
      if (raw.status === "Needs review" || raw.status === "Move to front") raw.status = "Return requested";
      logActivity("Supplier draft approved for " + batch.product + ". Status: " + raw.status + ".");
      render();
      schedulePush("draft approved");
      openDetail(id);
      el("detailMessage").textContent = "Draft approved. Copy it to send through your normal supplier channel.";
    });
    el("copyDraft").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(el("draftText").value);
        el("detailMessage").textContent = "Draft copied.";
      } catch (error) {
        el("draftText").select();
        el("detailMessage").textContent = "Copy blocked by browser. Text is selected for manual copy.";
      }
    });
  }

  function updateStatus(nextStatus) {
    const raw = state.batches.find((b) => b.id === selectedId);
    if (!raw) return;
    const check = L.canSetStatus(raw, nextStatus, today);
    if (!check.ok) {
      el("detailMessage").textContent = check.reason;
      return;
    }
    const previous = raw.status;
    raw.status = nextStatus;
    if (nextStatus !== "Returned") raw.outcomeConfirmed = false;
    logActivity(raw.product + " moved from " + previous + " to " + nextStatus + ".");
    render();
      schedulePush("status change");
    openDetail(selectedId);
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      const next = text[i + 1];
      if (char === '"' && quoted && next === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = !quoted;
      else if (char === "," && !quoted) { row.push(cell.trim()); cell = ""; }
      else if ((char === "\n" || char === "\r") && !quoted) {
        if (cell || row.length) { row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
        if (char === "\r" && next === "\n") i += 1;
      } else cell += char;
    }
    if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
    return rows.filter((r) => r.some(Boolean));
  }

  function importCsv(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) throw new Error("CSV needs a header row and at least one batch.");
    const headers = rows[0].map((h) => h.toLowerCase());
    const find = (...names) => headers.findIndex((h) => names.includes(h));
    const idx = {
      product: find("product"),
      batchCode: find("batch", "batch code", "batchcode"),
      quantity: find("quantity", "qty"),
      unitCost: find("unit cost ngn", "unit cost", "unitcost", "cost"),
      expiryDate: find("expiry date", "expiry", "expirydate"),
      supplier: find("supplier"),
      shelf: find("shelf location", "shelf", "location"),
      status: find("action status", "status")
    };
    if (idx.product < 0 || idx.expiryDate < 0) throw new Error("CSV must include Product and Expiry date columns.");
    const imported = rows.slice(1).map((row, index) => {
      const expiry = L.parseExpiry(row[idx.expiryDate]);
      if (!expiry) throw new Error("Bad expiry date on row " + (index + 2) + ". Use YYYY-MM-DD or YYYY-MM.");
      const status = L.STATUSES.includes(row[idx.status]) ? row[idx.status] : "Needs review";
      return {
        id: "import-" + Date.now() + "-" + index,
        product: row[idx.product] || "Unnamed product",
        batchCode: row[idx.batchCode] || "NO-BATCH",
        quantity: Number(row[idx.quantity]) || 0,
        unitCost: Number(String(row[idx.unitCost] || "0").replace(/[^0-9.]/g, "")) || 0,
        expiryDate: L.toISODate(expiry),
        supplier: row[idx.supplier] || "Unknown supplier",
        shelf: row[idx.shelf] || "Unassigned",
        status,
        owner: "Owner",
        dueDate: L.toISODate(today),
        outcomeConfirmed: false,
        draftState: "None",
        notes: "Imported locally."
      };
    });
    state.batches = imported;
    logActivity("Imported " + imported.length + " batches from CSV on this device.");
    render();
      schedulePush("CSV import");
    return imported.length;
  }

  function exportCsv() {
    const header = ["Product", "Batch", "Quantity", "Unit cost NGN", "Expiry date", "Supplier", "Shelf location", "Action status"];
    const lines = [header.join(",")].concat(state.batches.map((b) => [
      b.product, b.batchCode, b.quantity, b.unitCost, b.expiryDate, b.supplier, b.shelf, b.status
    ].map((value) => '"' + String(value ?? "").replace(/"/g, '""') + '"').join(",")));
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "rescueboard-batches.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function bindEvents() {
    ["searchInput", "bucketFilter", "shelfFilter", "statusFilter", "supplierFilter"].forEach((id) => {
      el(id).addEventListener("input", renderBatchList);
      el(id).addEventListener("change", renderBatchList);
    });
    el("clearFilters").addEventListener("click", () => clearAllFilters(false));
    ["searchInput", "bucketFilter", "shelfFilter", "statusFilter", "supplierFilter"].forEach((id) => {
      el(id).addEventListener("change", () => { renderShelves(); renderRadar(); renderSupplierChart(); });
    });
    document.querySelectorAll("[data-close-detail]").forEach((button) => {
      button.addEventListener("click", closeDetail);
    });
    document.querySelectorAll("[data-open-add]").forEach((link) => {
      link.addEventListener("click", (event) => {
        event.preventDefault();
        showView("data");
        const panel = el("add-batch");
        if (panel) { panel.open = true; safeScrollIntoView(panel, { behavior: "smooth", block: "start" }); }
      });
    });
    document.querySelectorAll("[data-nav]").forEach((link) => {
      link.addEventListener("click", (event) => {
        event.preventDefault();
        showView(link.dataset.nav);
      });
    });
    window.addEventListener("hashchange", () => {
      const raw = currentHash().replace(/^#/, "");
      showView(viewFromHash(), { updateHash: false });
      if (raw === "add-batch") { const panel = el("add-batch"); if (panel) panel.open = true; }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeDetail();
      if (event.key !== "Tab") return;
      const overlay = el("detailOverlay");
      if (!overlay || overlay.hidden) return;
      // The drawer is aria-modal, so keep Tab inside it until it closes.
      const focusable = [...overlay.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )].filter((node) => node.offsetParent !== null || node === document.activeElement);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !overlay.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    });
    el("addForm").addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(event.target);
      const expiry = L.parseExpiry(data.get("expiryDate"));
      const batch = {
        id: "manual-" + Date.now(),
        product: String(data.get("product")).trim(),
        batchCode: String(data.get("batchCode")).trim(),
        quantity: Number(data.get("quantity")) || 0,
        unitCost: Number(data.get("unitCost")) || 0,
        expiryDate: L.toISODate(expiry),
        supplier: String(data.get("supplier")).trim(),
        shelf: String(data.get("shelf")).trim(),
        status: "Needs review",
        owner: String(data.get("owner") || "Owner").trim(),
        dueDate: L.toISODate(today),
        outcomeConfirmed: false,
        draftState: "None",
        notes: "Added locally."
      };
      if (L.enrich(batch, today).bucket === "expired") batch.status = "Quarantined";
      state.batches.unshift(batch);
      logActivity("Added batch " + batch.product + " (" + batch.batchCode + ").");
      event.target.reset();
      render();
      schedulePush("batch added");
      setFilters({ bucket: "", shelf: "", status: "", supplier: "", query: batch.batchCode }, true);
    });
    el("csvInput").addEventListener("change", async (event) => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        const count = importCsv(await file.text());
        el("importMessage").textContent = "Imported " + count + " batches." + (syncConnection ? " Pushing to shared Sheet." : " Data stays on this device.");
        clearAllFilters(true);
      } catch (error) {
        el("importMessage").textContent = error.message;
      }
    });
    function resetDemo() {
      closeDetail();
      state = freshDemoState("Synthetic demo reset. Data remains in this browser only.");
      memoryState = state;
      clearAllFilters(false);
      el("importMessage").textContent = "Synthetic demo reset. 48 batches restored" + (syncConnection ? " and pushing to shared Sheet." : " on this device.");
      render();
      schedulePush("demo reset");
    }
    document.querySelectorAll("[data-action]").forEach((button) => {
      button.addEventListener("click", () => {
        if (button.dataset.action === "reset") resetDemo();
        if (button.dataset.action === "export") exportCsv();
      });
    });
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstall = event;
      el("installBtn").hidden = false;
    });
    el("installBtn").addEventListener("click", async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      el("installBtn").hidden = true;
    });
  }

  try {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        try {
          navigator.serviceWorker.register("service-worker.js").catch(console.warn);
        } catch (error) {
          console.warn("Service worker registration blocked.", error);
        }
      });
    }
  } catch (error) {
    console.warn("Service worker check blocked.", error);
  }

  function init() {
    try {
      bindEvents();
      bindSyncEvents();
    } catch (error) {
      console.error("Event binding failed. Rendering demo anyway.", error);
    }
    try {
      render();
    } catch (error) {
      console.error("Initial render failed.", error);
      state = { batches: [], activity: [], loadError: "Initial render failed. Use Reset demo to restore the synthetic batches." };
      memoryState = state;
      try { renderLoadError(); } catch (fallbackError) { console.error(fallbackError); }
    }
    try {
      showView(viewFromHash(), { replaceHash: true, scroll: false });
    } catch (error) {
      console.warn("Initial view switch failed. Dashboard remains visible.", error);
    }
    if (syncConnection) {
      pullFromSheet("on load").catch((error) => console.warn("Initial sheet pull failed.", error));
    }
    const label = el("asOfLabel");
    if (label && /Loading demo data/i.test(label.textContent || "")) {
      label.textContent = state.loadError
        ? "Demo data could not load. Use Reset demo to restore the synthetic batches."
        : "Synthetic demo ready. Entered cost only.";
    }
  }

  init();
})();
