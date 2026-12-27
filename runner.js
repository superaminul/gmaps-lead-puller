// Live Runner Dashboard Controller for Google Maps Lead Puller v1.0.4
// Features:
//  - Front-and-center 4-stage Progress Tracker + Progress Bar + Elapsed Timer
//  - Front-and-center Live Activity Feed showing every shop & exact step
//  - Pre-website deduplication + compact Website Scan Cache (never loads the same website twice!)
//  - Live row-by-row table streaming + 1-click TSV copy for Google Sheets
//  - Background-safe keepalive, chunked stop-aware sleep & storage quota/corruption recovery

const SETTINGS_KEY = "gmaps_lp_settings_v1";
const LEADS_KEY = "gmaps_lp_leads_v1";
const SKIPPED_KEY = "gmaps_lp_skipped_v1";
const SEEN_KEY = "gmaps_lp_seen_v1";
const QUICK_LAUNCH_KEY = "gmaps_quick_launch";
const MAX_SEEN_ENTRIES = 5000;

const U = window.GMapsLeadUtils;

const DEFAULT_SETTINGS = {
  mode: "single",
  category: "dashcam installation",
  location: "Toronto, GTA",
  batchText: "dashcam installation | Toronto, GTA",
  batchDefaultLoc: "Toronto, GTA",
  maxResults: 60,
  delayMs: 900,
  extraCities: "",
  strictLocation: true,
  requireMustFields: true,
  websiteFirst: true,
  checkContactPage: true,
  backgroundSafe: true,
  focusMaps: false,
  includeHeader: false
};

let settings = { ...DEFAULT_SETTINGS };
let leads = [];
let skipped = [];
let seenKeys = new Set();
let seenNames = new Set();
let seenBrands = new Set();
let seenDomains = new Set();
let seenPhones = new Set();
let copiedCount = 0;
let isRunning = false;
let stopRequested = false;
let activeView = "leads";
let runStartTime = 0;
let timerHandle = null;
let keepalivePort = null;
let keepaliveTimer = null;
let keepaliveReconnectTimer = null;
let copyAllResetTimer = null;
let copyNewResetTimer = null;
let storageWarnedThisRun = false;
const logEntries = [];
const DEFAULT_TITLE = "Google Maps Lead Puller — Live Dashboard";
const REMOTE_MANIFEST_URL = "https://raw.githubusercontent.com/superaminul/gmaps-lead-puller/main/manifest.json";
const RELEASES_URL = "https://github.com/superaminul/gmaps-lead-puller/releases/latest";
const MAX_WEBSITE_CACHE_ENTRIES = 500;
const TRACKING_QUERY_PARAMS = new Set([
  "fbclid",
  "gclid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "source",
  "_ga",
  "srsltid",
  "igshid"
]);

const els = {};

// Unthrottled, stop-aware sleep via service worker so background-tab timer clamping NEVER stalls long runs!
async function backgroundSafeSleep(ms) {
  let remaining = Math.max(0, Number(ms) || 0);
  while (remaining > 0 && !stopRequested) {
    const chunk = Math.min(remaining, 500);
    const resp = await sendBg({ type: "GMAPS_SLEEP", ms: chunk });
    if (!resp || !resp.ok) {
      await new Promise((resolve) => setTimeout(resolve, chunk));
    }
    remaining -= chunk;
  }
}

function scheduleKeepaliveReconnect() {
  if (keepaliveReconnectTimer) return;
  if (!isRunning || stopRequested) return;
  keepaliveReconnectTimer = setTimeout(() => {
    keepaliveReconnectTimer = null;
    if (isRunning && !stopRequested) {
      startKeepalive();
    }
  }, 500);
}

function startKeepalive() {
  stopKeepalive();
  try {
    keepalivePort = chrome.runtime.connect({ name: "gmaps_runner_keepalive" });
    keepalivePort.onDisconnect.addListener(() => {
      // Consume lastError to avoid unchecked console noise on service-worker restarts
      void chrome.runtime.lastError;
      if (keepaliveTimer) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
      keepalivePort = null;
      scheduleKeepaliveReconnect();
    });
    keepaliveTimer = setInterval(() => {
      if (!keepalivePort) {
        scheduleKeepaliveReconnect();
        return;
      }
      try {
        keepalivePort.postMessage({ type: "PING" });
      } catch (_) {
        keepalivePort = null;
        scheduleKeepaliveReconnect();
      }
    }, 20000);
  } catch (_) {
    keepalivePort = null;
    scheduleKeepaliveReconnect();
  }
}

function stopKeepalive() {
  if (keepaliveReconnectTimer) {
    clearTimeout(keepaliveReconnectTimer);
    keepaliveReconnectTimer = null;
  }
  if (keepaliveTimer) {
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  }
  if (keepalivePort) {
    try {
      keepalivePort.disconnect();
    } catch (_) {}
    keepalivePort = null;
  }
}

function setTabTitle(text) {
  document.title = text || DEFAULT_TITLE;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sendBg(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(resp || { ok: false, error: "No response from background worker." });
      }
    });
  });
}

function normalizeWebsiteKey(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const kept = [];
    for (const [k, v] of u.searchParams.entries()) {
      const kl = k.toLowerCase();
      if (kl.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(kl)) continue;
      kept.push(`${kl}=${v}`);
    }
    kept.sort();
    const qs = kept.length > 0 ? `?${kept.join("&")}` : "";
    return `${u.hostname.replace(/^www\./i, "").toLowerCase()}${u.pathname.replace(/\/+$/, "").toLowerCase()}${qs}`;
  } catch {
    return String(rawUrl || "").trim().toLowerCase();
  }
}

// Compacts a scanned website payload before caching so long batch runs never hold hundreds of MB of raw HTML
function compactScanPayload(scanResp) {
  if (!scanResp || !scanResp.scanned) return null;
  const textPhones = U.extractPhonesFromData(scanResp.text || "", [], [], false).slice(0, 12);
  const textEmails = U.extractEmailsFromData(scanResp.text || "", [], [], scanResp.url || "").slice(0, 12);
  const htmlFbs = U.extractFacebookLinksFromData([], scanResp.rawHtml || "").slice(0, 8);
  return {
    scanned: true,
    url: String(scanResp.url || ""),
    telLinks: Array.isArray(scanResp.telLinks) ? scanResp.telLinks.slice(0, 20) : [],
    mailtoLinks: Array.isArray(scanResp.mailtoLinks) ? scanResp.mailtoLinks.slice(0, 20) : [],
    fbLinks: Array.isArray(scanResp.fbLinks) ? scanResp.fbLinks.slice(0, 20) : [],
    jsonLdPhones: Array.isArray(scanResp.jsonLdPhones) ? scanResp.jsonLdPhones.slice(0, 20) : [],
    jsonLdEmails: Array.isArray(scanResp.jsonLdEmails) ? scanResp.jsonLdEmails.slice(0, 20) : [],
    text: [...textPhones, ...textEmails].join(" "),
    rawHtml: htmlFbs.join(" ")
  };
}

function setWebsiteCache(cache, key, value) {
  if (cache.size >= MAX_WEBSITE_CACHE_ENTRIES && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, value);
}

function isTransientWorkerError(errText) {
  return /message port closed|could not establish connection|extension context|no response|worker tab was closed/i.test(
    String(errText || "")
  );
}

function extractCanonicalPlaceId(placeUrl) {
  const s = String(placeUrl || "");
  if (!s) return "";
  const hexMatch = s.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
  if (hexMatch) return hexMatch[1].toLowerCase();
  const chijMatch = s.match(/\b(ChIJ[A-Za-z0-9_-]{10,})\b/);
  if (chijMatch) return chijMatch[1];
  return "";
}

function shortHost(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, "");
  } catch {
    return rawUrl || "";
  }
}

function setBadge(text, tone = "neutral") {
  els.badge.textContent = text;
  els.badge.dataset.tone = tone;
}

function formatElapsed(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function startTimer() {
  runStartTime = Date.now();
  els.progressTimer.textContent = "00:00";
  if (timerHandle) clearInterval(timerHandle);
  timerHandle = setInterval(() => {
    els.progressTimer.textContent = formatElapsed(Date.now() - runStartTime);
  }, 1000);
}

function stopTimer() {
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
  if (runStartTime > 0 && els.progressTimer) {
    els.progressTimer.textContent = formatElapsed(Date.now() - runStartTime);
  }
}

// Updates the 4-stage pipeline visually: "idle" | "search" | "place" | "website" | "save" | "done"
function setPipelineStage(stage) {
  const order = ["search", "place", "website", "save"];
  const idx = order.indexOf(stage);

  order.forEach((key, i) => {
    const node = els[`stage_${key}`];
    if (!node) return;
    node.classList.remove("active", "done");
    if (stage === "done") {
      node.classList.add("done");
    } else if (idx >= 0) {
      if (i < idx) node.classList.add("done");
      else if (i === idx) node.classList.add("active");
    }
  });
}

function setTrackerStatus(kicker, title, detail, isIdle = false) {
  els.nowKicker.textContent = kicker;
  els.nowTitle.textContent = title;
  els.nowDetail.textContent = detail;
  els.nowDetail.classList.toggle("idle", isIdle);
}

function updateProgressBar(doneCount, totalCount, sessionSaved, sessionSkipped) {
  const pct = totalCount > 0 ? Math.min(100, Math.round((doneCount / totalCount) * 100)) : 0;
  els.progressFill.style.width = `${pct}%`;
  els.progressPct.textContent = `${pct}%`;
  els.progressRatio.textContent = `${doneCount} / ${totalCount} shops`;
  els.progressSaved.textContent = `Saved: ${sessionSaved}`;
  els.progressSkipped.textContent = `Skipped: ${sessionSkipped}`;
  if (isRunning && totalCount > 0) {
    setTabTitle(`(${doneCount}/${totalCount}) ✓${sessionSaved} — GMaps Puller`);
  }
}

function addActivity(tag, tone, shop, msg) {
  logEntries.unshift({
    tag,
    tone,
    shop,
    msg,
    ts: new Date().toLocaleTimeString([], { hour12: false })
  });
  if (logEntries.length > 100) logEntries.pop();
  renderLogs();
}

function renderLogs() {
  els.activityCount.textContent = `${logEntries.length} event${logEntries.length === 1 ? "" : "s"}`;
  if (logEntries.length === 0) {
    els.logList.innerHTML = `
      <div class="act-row">
        <span class="act-tag run">READY</span>
        <span class="act-shop">System Ready</span>
        <span class="act-msg">Click "Start Puller" to watch every step live here.</span>
        <span class="act-time">--:--:--</span>
      </div>`;
    return;
  }

  els.logList.innerHTML = logEntries
    .map(
      (item) => `
      <div class="act-row">
        <span class="act-tag ${escapeHtml(item.tone)}">${escapeHtml(item.tag)}</span>
        <span class="act-shop" title="${escapeHtml(item.shop)}">${escapeHtml(item.shop)}</span>
        <span class="act-msg" title="${escapeHtml(item.msg)}">${escapeHtml(item.msg)}</span>
        <span class="act-time">${escapeHtml(item.ts)}</span>
      </div>`
    )
    .join("");
}

function toSafeString(val) {
  return typeof val === "string" ? val : "";
}

function sanitizeSettings(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { cleaned: { ...DEFAULT_SETTINGS }, repaired: Boolean(raw) };
  }
  const maxRes = parseInt(raw.maxResults, 10);
  const delay = parseInt(raw.delayMs, 10);
  const cleaned = {
    mode: raw.mode === "batch" ? "batch" : "single",
    category: typeof raw.category === "string" ? raw.category : DEFAULT_SETTINGS.category,
    location: typeof raw.location === "string" ? raw.location : DEFAULT_SETTINGS.location,
    batchText: typeof raw.batchText === "string" ? raw.batchText : DEFAULT_SETTINGS.batchText,
    batchDefaultLoc:
      typeof raw.batchDefaultLoc === "string" ? raw.batchDefaultLoc : DEFAULT_SETTINGS.batchDefaultLoc,
    maxResults: Number.isFinite(maxRes) && maxRes >= 1 && maxRes <= 500 ? maxRes : DEFAULT_SETTINGS.maxResults,
    delayMs: Number.isFinite(delay) && delay >= 0 && delay <= 10000 ? delay : DEFAULT_SETTINGS.delayMs,
    extraCities: typeof raw.extraCities === "string" ? raw.extraCities : DEFAULT_SETTINGS.extraCities,
    strictLocation: raw.strictLocation !== false,
    requireMustFields: raw.requireMustFields !== false,
    websiteFirst: raw.websiteFirst !== false,
    checkContactPage: raw.checkContactPage !== false,
    backgroundSafe: raw.backgroundSafe !== false,
    focusMaps: Boolean(raw.focusMaps),
    includeHeader: Boolean(raw.includeHeader)
  };
  return { cleaned, repaired: false };
}

function sanitizeLead(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const name = U.normalizeWhitespace(toSafeString(raw.name));
  if (!name) return null;
  return {
    name,
    phone: toSafeString(raw.phone),
    email: toSafeString(raw.email),
    facebook: toSafeString(raw.facebook),
    address: toSafeString(raw.address),
    website: toSafeString(raw.website),
    placeUrl: toSafeString(raw.placeUrl),
    source: toSafeString(raw.source) || "Google Maps",
    phoneFrom: toSafeString(raw.phoneFrom),
    fbFrom: toSafeString(raw.fbFrom),
    niche: toSafeString(raw.niche),
    searchLocation: toSafeString(raw.searchLocation)
  };
}

function sanitizeSkipped(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return {
    name: toSafeString(raw.name) || "Unknown",
    phone: toSafeString(raw.phone),
    email: toSafeString(raw.email),
    facebook: toSafeString(raw.facebook),
    address: toSafeString(raw.address),
    website: toSafeString(raw.website),
    placeUrl: toSafeString(raw.placeUrl),
    reason: toSafeString(raw.reason) || "Skipped"
  };
}

function saveSettings() {
  try {
    chrome.storage.local.set({ [SETTINGS_KEY]: settings }, () => {
      if (chrome.runtime.lastError) {
        console.warn("Settings save warning:", chrome.runtime.lastError.message);
      }
    });
  } catch (_) {}
}

function saveData() {
  // Cap skipped log at 500 items so storage stays fast & never hits quota
  if (skipped.length > 500) {
    skipped = skipped.slice(0, 500);
  }
  try {
    chrome.storage.local.set(
      {
        [LEADS_KEY]: leads,
        [SKIPPED_KEY]: skipped
      },
      () => {
        if (!chrome.runtime.lastError) return;
        const errMsg = chrome.runtime.lastError.message || "Storage error";
        console.warn("Storage save warning:", errMsg);

        // Quota recovery: aggressively trim skipped log first to keep all valid leads persisted!
        if (skipped.length > 100) {
          skipped = skipped.slice(0, 100);
        } else if (skipped.length > 0) {
          skipped = [];
        }
        chrome.storage.local.set({ [LEADS_KEY]: leads, [SKIPPED_KEY]: skipped }, () => {
          if (chrome.runtime.lastError) {
            // Last resort: save leads alone
            chrome.storage.local.set({ [LEADS_KEY]: leads, [SKIPPED_KEY]: [] }, () => {
              if (chrome.runtime.lastError && !storageWarnedThisRun) {
                storageWarnedThisRun = true;
                addActivity(
                  "WARN",
                  "err",
                  "Storage Quota",
                  "Browser storage is full — export CSV or copy leads soon!"
                );
              }
            });
          } else if (!storageWarnedThisRun) {
            storageWarnedThisRun = true;
            addActivity(
              "WARN",
              "skip",
              "Storage Quota",
              "Trimmed skipped log to preserve all valid leads in storage."
            );
          }
        });
      }
    );
  } catch (err) {
    console.warn("Storage save exception:", err);
  }
}

function extractCanonicalPlaceKey(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const dataIdMatch = rawUrl.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    if (dataIdMatch) return dataIdMatch[1].toLowerCase();
    const u = new URL(rawUrl);
    const match = u.pathname.match(/^(\/maps\/place\/[^/]+)/);
    if (match) return decodeURIComponent(match[1]).toLowerCase();
    return u.pathname.toLowerCase();
  } catch {
    return "";
  }
}

function normShopNameForHistory(name) {
  return U.normalizeWhitespace(name).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function trimSetToLimit(setObj, limit) {
  while (setObj.size > limit) {
    const oldest = setObj.values().next().value;
    setObj.delete(oldest);
  }
}

function saveSeenHistory() {
  trimSetToLimit(seenKeys, MAX_SEEN_ENTRIES);
  trimSetToLimit(seenNames, MAX_SEEN_ENTRIES);
  trimSetToLimit(seenBrands, MAX_SEEN_ENTRIES);
  trimSetToLimit(seenDomains, MAX_SEEN_ENTRIES);
  trimSetToLimit(seenPhones, MAX_SEEN_ENTRIES);
  try {
    chrome.storage.local.set(
      {
        [SEEN_KEY]: {
          keys: Array.from(seenKeys),
          names: Array.from(seenNames),
          brands: Array.from(seenBrands),
          domains: Array.from(seenDomains),
          phones: Array.from(seenPhones)
        }
      },
      () => {
        void chrome.runtime.lastError;
      }
    );
  } catch (_) {}
}

// Records a specific Maps listing as checked.
// Only records brand/domain/phone when `isSavedLead` is true so if Branch A had no phone,
// Branch B of the same company in another GTA city can still be picked up!
function recordSeenPlace(placeKey, placeUrl, name, isSavedLead = false, extra = null) {
  let changed = false;
  const k1 = placeKey ? String(placeKey).toLowerCase() : "";
  const k2 = extractCanonicalPlaceKey(placeUrl);
  const n = normShopNameForHistory(name);
  if (k1 && !seenKeys.has(k1)) {
    seenKeys.add(k1);
    changed = true;
  }
  if (k2 && !seenKeys.has(k2)) {
    seenKeys.add(k2);
    changed = true;
  }
  if (n && !seenNames.has(n)) {
    seenNames.add(n);
    changed = true;
  }
  if (isSavedLead) {
    const bKey = U.normalizeBrandKey(name);
    if (bKey && !seenBrands.has(bKey)) {
      seenBrands.add(bKey);
      changed = true;
    }
    const dom = extra && extra.website ? U.extractBusinessDomainKey(extra.website) : "";
    if (dom && !seenDomains.has(dom)) {
      seenDomains.add(dom);
      changed = true;
    }
    const ph = extra && extra.phone ? U.phoneDigitsKey(extra.phone) : "";
    if (ph && ph.length >= 10 && !seenPhones.has(ph)) {
      seenPhones.add(ph);
      changed = true;
    }
  }
  if (changed) {
    saveSeenHistory();
    updateResetSeenButton();
  }
}

function collectKnownPlacesForDiscovery() {
  const keys = new Set(seenKeys);
  const names = new Set(seenNames);
  const brands = new Set(seenBrands);

  for (const item of leads) {
    const k = extractCanonicalPlaceKey(item && item.placeUrl);
    const n = normShopNameForHistory(item && item.name);
    const b = U.normalizeBrandKey(item && item.name);
    if (k) keys.add(k);
    if (n) names.add(n);
    if (b) brands.add(b);
  }
  for (const item of skipped) {
    const k = extractCanonicalPlaceKey(item && item.placeUrl);
    const n = normShopNameForHistory(item && item.name);
    if (k) keys.add(k);
    if (n) names.add(n);
  }

  return {
    knownKeys: Array.from(keys),
    knownNames: Array.from(names),
    knownBrands: Array.from(brands)
  };
}

function updateResetSeenButton() {
  if (!els.resetSeenBtn) return;
  const count = Math.max(seenKeys.size, seenNames.size, seenBrands.size);
  els.resetSeenBtn.textContent = `Reset Seen (${count})`;
  els.resetSeenBtn.disabled = isRunning || count === 0;
}

async function loadState() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get([SETTINGS_KEY, LEADS_KEY, SKIPPED_KEY, SEEN_KEY, QUICK_LAUNCH_KEY], (res) => {
        if (chrome.runtime.lastError || !res || typeof res !== "object") {
          console.warn(
            "Storage load recovery:",
            chrome.runtime.lastError ? chrome.runtime.lastError.message : "empty state"
          );
          resolve(null);
          return;
        }

        let needsRepairSave = false;

        if (res[SETTINGS_KEY] !== undefined) {
          const { cleaned, repaired } = sanitizeSettings(res[SETTINGS_KEY]);
          settings = cleaned;
          if (repaired) needsRepairSave = true;
        }

        if (Array.isArray(res[LEADS_KEY])) {
          const cleanedLeads = [];
          for (const item of res[LEADS_KEY]) {
            const safe = sanitizeLead(item);
            if (safe) cleanedLeads.push(safe);
            else needsRepairSave = true;
          }
          leads = cleanedLeads;
        } else if (res[LEADS_KEY] !== undefined) {
          leads = [];
          needsRepairSave = true;
        }

        if (Array.isArray(res[SKIPPED_KEY])) {
          const cleanedSkipped = [];
          for (const item of res[SKIPPED_KEY]) {
            const safe = sanitizeSkipped(item);
            if (safe) cleanedSkipped.push(safe);
            else needsRepairSave = true;
          }
          skipped = cleanedSkipped.slice(0, 500);
        } else if (res[SKIPPED_KEY] !== undefined) {
          skipped = [];
          needsRepairSave = true;
        }

        if (res[SEEN_KEY] && typeof res[SEEN_KEY] === "object") {
          const rawKeys = Array.isArray(res[SEEN_KEY].keys) ? res[SEEN_KEY].keys : [];
          const rawNames = Array.isArray(res[SEEN_KEY].names) ? res[SEEN_KEY].names : [];
          const rawBrands = Array.isArray(res[SEEN_KEY].brands) ? res[SEEN_KEY].brands : [];
          const rawDomains = Array.isArray(res[SEEN_KEY].domains) ? res[SEEN_KEY].domains : [];
          const rawPhones = Array.isArray(res[SEEN_KEY].phones) ? res[SEEN_KEY].phones : [];
          seenKeys = new Set(rawKeys.filter((x) => typeof x === "string" && x));
          seenNames = new Set(rawNames.filter((x) => typeof x === "string" && x));
          seenBrands = new Set(rawBrands.filter((x) => typeof x === "string" && x));
          seenDomains = new Set(rawDomains.filter((x) => typeof x === "string" && x));
          seenPhones = new Set(rawPhones.filter((x) => typeof x === "string" && x));
        }
        // Backfill seenHistory from any existing saved leads so old sessions immediately get skip-ahead & brand dedupe!
        let backfilled = false;
        for (const item of leads) {
          const k = extractCanonicalPlaceKey(item.placeUrl);
          const n = normShopNameForHistory(item.name);
          const b = U.normalizeBrandKey(item.name);
          const d = U.extractBusinessDomainKey(item.website);
          const p = U.phoneDigitsKey(item.phone);
          if (k && !seenKeys.has(k)) { seenKeys.add(k); backfilled = true; }
          if (n && !seenNames.has(n)) { seenNames.add(n); backfilled = true; }
          if (b && !seenBrands.has(b)) { seenBrands.add(b); backfilled = true; }
          if (d && !seenDomains.has(d)) { seenDomains.add(d); backfilled = true; }
          if (p && p.length >= 10 && !seenPhones.has(p)) { seenPhones.add(p); backfilled = true; }
        }
        if (backfilled) saveSeenHistory();

        if (needsRepairSave) {
          saveSettings();
          saveData();
        }

        resolve(res[QUICK_LAUNCH_KEY] || null);
      });
    } catch (_) {
      resolve(null);
    }
  });
}

async function copyTextToClipboard(text) {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {}
    document.body.removeChild(ta);
    return ok;
  }
}

function updateStatsAndButtons() {
  const total = leads.length;
  const withEmail = leads.filter((l) => l.email).length;
  const withFb = leads.filter((l) => l.facebook).length;
  const fromWeb = leads.filter((l) => l.source && l.source.includes("Website")).length;
  const newCount = Math.max(0, total - copiedCount);

  els.statTotal.textContent = String(total);
  els.statEmail.textContent = String(withEmail);
  els.statFb.textContent = String(withFb);
  els.statWeb.textContent = String(fromWeb);
  els.statSkip.textContent = String(skipped.length);

  els.validCount.textContent = String(total);
  els.skippedCount.textContent = String(skipped.length);

  els.copyAllBtn.textContent = `Copy All for Google Sheets (${total})`;
  els.copyAllBtn.disabled = total === 0;

  els.copyNewBtn.textContent = `Copy New (${newCount})`;
  els.copyNewBtn.disabled = newCount === 0;

  els.exportCsvBtn.disabled = total === 0;
  updateResetSeenButton();
}

function renderLeadsTable(highlightLastIndex = -1) {
  updateStatsAndButtons();

  if (leads.length === 0) {
    els.leadsTbody.innerHTML = `
      <tr>
        <td colspan="7" class="empty-state">
          No leads pulled yet. Click <b>Start Puller</b> — shops will stream in one by one!
        </td>
      </tr>`;
    return;
  }

  els.leadsTbody.innerHTML = leads
    .map((lead, idx) => {
      const fbHtml = lead.facebook
        ? `<a class="cell-link" href="${escapeHtml(lead.facebook)}" target="_blank" rel="noopener">${escapeHtml(
            lead.facebook.replace(/^https?:\/\/(?:www\.)?/i, "")
          )}</a>`
        : `<span class="cell-muted">—</span>`;
      const emailHtml = lead.email
        ? `<span class="cell-mono">${escapeHtml(lead.email)}</span>`
        : `<span class="cell-muted">—</span>`;
      const srcClass = lead.source && lead.source.startsWith("Website") ? "web" : "";
      const rowCls = idx === highlightLastIndex ? "new-row" : "";

      return `
        <tr class="${rowCls}" data-idx="${idx}">
          <td class="cell-mono">${idx + 1}</td>
          <td>
            <div style="font-weight:600;color:#f8fafc;">${escapeHtml(lead.name)}</div>
            <span class="src-tag ${srcClass}">${escapeHtml(lead.source || "Google Maps")}</span>
          </td>
          <td class="cell-mono">${escapeHtml(lead.phone)}</td>
          <td>${emailHtml}</td>
          <td>${fbHtml}</td>
          <td>${escapeHtml(lead.address)}</td>
          <td style="white-space:nowrap;">
            <button class="mini-btn" data-action="copy-row" data-idx="${idx}">Copy</button>
            <button class="mini-btn del" data-action="del-row" data-idx="${idx}">&times;</button>
          </td>
        </tr>`;
    })
    .join("");
}

function renderSkippedTable() {
  updateStatsAndButtons();

  if (skipped.length === 0) {
    els.skippedTbody.innerHTML = `<tr><td colspan="5" class="empty-state">No skipped places yet.</td></tr>`;
    return;
  }

  els.skippedTbody.innerHTML = skipped
    .map(
      (item, idx) => `
      <tr>
        <td style="font-weight:600;">${escapeHtml(item.name || "Unknown")}</td>
        <td><span class="src-tag skip">${escapeHtml(item.reason || "Skipped")}</span></td>
        <td class="cell-mono">${escapeHtml(item.phone || "—")}</td>
        <td>${escapeHtml(item.address || "—")}</td>
        <td>
          <button class="mini-btn" data-action="force-add" data-idx="${idx}">Force Add</button>
        </td>
      </tr>`
    )
    .join("");
}

function setMode(mode) {
  settings.mode = mode === "batch" ? "batch" : "single";
  els.modeSingleBtn.classList.toggle("active", settings.mode === "single");
  els.modeBatchBtn.classList.toggle("active", settings.mode === "batch");
  els.singlePanel.classList.toggle("hidden", settings.mode !== "single");
  els.batchPanel.classList.toggle("hidden", settings.mode !== "batch");
  saveSettings();
}

function setView(view) {
  activeView = view === "skipped" ? "skipped" : "leads";
  els.viewLeadsBtn.classList.toggle("active", activeView === "leads");
  els.viewSkippedBtn.classList.toggle("active", activeView === "skipped");
  els.leadsWrap.classList.toggle("hidden", activeView !== "leads");
  els.skippedWrap.classList.toggle("hidden", activeView !== "skipped");
}

function buildActiveJobs() {
  if (settings.mode === "batch") {
    return U.parseSearchJobs(els.batchTa.value, els.batchDefaultLoc.value);
  }
  const category = U.normalizeWhitespace(els.categoryInput.value);
  const location = U.normalizeWhitespace(els.locationInput.value);
  if (!category) return [];
  return [{ category, location }];
}

function findDuplicateReason(candidate) {
  if (!candidate || typeof candidate !== "object") return "";

  const bKey = U.normalizeBrandKey(candidate.name);
  if (bKey && seenBrands.has(bKey)) {
    return `Duplicate business/brand (${bKey}) already collected`;
  }
  const dom = U.extractBusinessDomainKey(candidate.website);
  if (dom && seenDomains.has(dom)) {
    return `Duplicate company website (${dom}) already collected`;
  }
  const ph = U.phoneDigitsKey(candidate.phone);
  if (ph && ph.length >= 10 && seenPhones.has(ph)) {
    return "Duplicate phone number already collected";
  }

  for (const existing of leads) {
    const check = U.areSameBusiness(candidate, existing);
    if (check.same) {
      return `Duplicate branch — ${check.reason}`;
    }
  }
  return "";
}

function isDuplicateLead(candidate) {
  return Boolean(findDuplicateReason(candidate));
}

// Checks duplicate BEFORE opening the website (catches same-brand branches across GTA cities,
// same company website, same phone, or same Maps listing!)
function findDuplicateBeforeWebsite(name, address, mapsPhone, placeUrl, website) {
  return findDuplicateReason({
    name,
    address,
    phone: mapsPhone,
    placeUrl,
    website
  });
}

function setControlsLocked(locked) {
  els.startBtn.disabled = locked;
  els.stopBtn.disabled = !locked;
  els.clearBtn.disabled = locked;
  if (els.resetSeenBtn) els.resetSeenBtn.disabled = locked || Math.max(seenKeys.size, seenNames.size, seenBrands.size) === 0;
  els.categoryInput.disabled = locked;
  els.locationInput.disabled = locked;
  els.batchTa.disabled = locked;
  els.batchDefaultLoc.disabled = locked;
  els.modeSingleBtn.disabled = locked;
  els.modeBatchBtn.disabled = locked;
  els.liveDot.classList.toggle("pulsing", locked);
}

async function runPuller() {
  if (isRunning) return;

  const jobs = buildActiveJobs();
  if (jobs.length === 0) {
    setBadge("Enter a category/niche first!", "error");
    return;
  }

  isRunning = true;
  stopRequested = false;
  storageWarnedThisRun = false;
  setControlsLocked(true);
  startKeepalive();
  startTimer();
  setTabTitle("Searching Maps... — GMaps Puller");

  let sessionAdded = 0;
  let sessionSkipped = 0;
  let blockedReason = "";

  // Compact Website scan cache for this run: NEVER opens the same website twice!
  const websiteCache = new Map();

  try {
    for (let j = 0; j < jobs.length; j++) {
      if (stopRequested) break;

      const job = jobs[j];
      const jobLabel = job.location ? `${job.category} (${job.location})` : job.category;
      const searchUrl = U.buildGoogleMapsSearchUrl(job.category, job.location);

      const targetLeads = Math.max(1, parseInt(settings.maxResults, 10) || 20);
      // Ask Maps to scroll past already-seen shops and gather a buffer of NEW candidates
      // so even if some shops get skipped (missing phone / outside GTA), we still hit targetLeads!
      const discoverBuffer = Math.min(180, Math.ceil(targetLeads * 1.6) + 8);
      const { knownKeys, knownNames, knownBrands } = collectKnownPlacesForDiscovery();

      setPipelineStage("search");
      setTrackerStatus(
        `SEARCH ${j + 1} OF ${jobs.length}`,
        `Searching Google Maps: ${jobLabel}`,
        knownKeys.length > 0
          ? `Scrolling past ${knownKeys.length} already-seen shops to find ${targetLeads} NEW leads...`
          : `Opening Google Maps and scrolling the list for ${targetLeads} NEW leads...`
      );
      setBadge(`Searching Maps [${j + 1}/${jobs.length}]...`, "working");
      updateProgressBar(0, targetLeads, sessionAdded, sessionSkipped);
      addActivity(
        "SEARCH",
        "run",
        jobLabel,
        knownKeys.length > 0
          ? `Skipping ${knownKeys.length} already-seen shops & scrolling for ${targetLeads} NEW leads...`
          : `Opening Google Maps & collecting shops (target: ${targetLeads} new leads)...`
      );

      const discovery = await sendBg({
        type: "GMAPS_DISCOVER_PLACES",
        searchUrl,
        maxResults: discoverBuffer,
        scrollPauseMs: 1200,
        backgroundSafe: settings.backgroundSafe,
        focusMaps: settings.focusMaps,
        knownKeys,
        knownNames,
        knownBrands
      });

      if (stopRequested) break;

      if (!discovery || !discovery.ok) {
        const errMsg = (discovery && discovery.error) || "Google Maps search failed.";
        addActivity("ERROR", "err", jobLabel, errMsg);
        setBadge(errMsg, "error");
        if (discovery && discovery.blocked) {
          blockedReason = errMsg;
          stopRequested = true;
          break;
        }
        continue;
      }

      const places = Array.isArray(discovery.places) ? discovery.places : [];
      const skippedKnown = Number(discovery.skippedKnownCount) || 0;
      if (places.length === 0) {
        const msg =
          skippedKnown > 0
            ? `All ${skippedKnown} shops found on Google Maps were already pulled! Click "Reset Seen" to start over from #1, or try a new niche/location.`
            : discovery.note || "0 new places found on Google Maps.";
        addActivity("EMPTY", "skip", jobLabel, msg);
        continue;
      }

      addActivity(
        "FOUND",
        "ok",
        jobLabel,
        skippedKnown > 0
          ? `Skipped ${skippedKnown} already-seen shops → found ${places.length} NEW shops (target: ${targetLeads} leads)!`
          : `Discovered ${places.length} NEW shops — pulling up to ${targetLeads} valid leads!`
      );
      updateProgressBar(0, Math.min(targetLeads, places.length), sessionAdded, sessionSkipped);

      const preferOntario = /toronto|gta|ontario|\bon\b|mississauga|brampton|vaughan|markham|oakville|ottawa/i.test(
        `${job.location} ${settings.extraCities}`
      );

      let jobSaved = 0;

      for (let i = 0; i < places.length; i++) {
        if (stopRequested) break;
        if (jobSaved >= targetLeads) {
          addActivity("TARGET", "ok", jobLabel, `Reached target of ${targetLeads} NEW leads!`);
          break;
        }

        const place = places[i];
        if (!place || typeof place !== "object") {
          sessionSkipped++;
          continue;
        }

        const placeLabel = U.normalizeWhitespace(place.name || "Unknown Shop");
        const shopCounter = `New ${jobSaved}/${targetLeads} (checking #${i + 1}/${places.length})`;

        try {
          // STAGE 2: Read Google Maps details
          setPipelineStage("place");
          setTrackerStatus(
            `${jobLabel.toUpperCase()} · ${shopCounter}`,
            placeLabel,
            "Reading Name, Address, Phone & Website from Google Maps..."
          );
          setBadge(`${shopCounter}: ${placeLabel}`, "working");

          let mapsData = await sendBg({
            type: "GMAPS_EXTRACT_PLACE",
            place,
            placeUrl: place.placeUrl
          });

          // Single retry on transient MV3 service-worker restart / messaging drop
          if (
            !stopRequested &&
            (!mapsData || (!mapsData.ok && !mapsData.blocked && isTransientWorkerError(mapsData.error)))
          ) {
            await backgroundSafeSleep(600);
            if (!stopRequested) {
              if (!keepalivePort) startKeepalive();
              mapsData = await sendBg({
                type: "GMAPS_EXTRACT_PLACE",
                place,
                placeUrl: place.placeUrl
              });
            }
          }

          if (stopRequested) break;

          if (!mapsData || !mapsData.ok) {
            sessionSkipped++;
            const errText = (mapsData && mapsData.error) || "timeout";
            addActivity("ERROR", "err", placeLabel, `Could not read Maps details (${errText})`);
            updateProgressBar(i + 1, places.length, sessionAdded, sessionSkipped);
            if (mapsData && mapsData.blocked) {
              blockedReason = errText;
              stopRequested = true;
              break;
            }
            continue;
          }

          const shopName = U.normalizeWhitespace(mapsData.name || placeLabel);
          const shopAddress = U.normalizeWhitespace(mapsData.address || "");
          const mapsPhone = U.formatPhone(mapsData.phone || "");
          const placeUrl = mapsData.placeUrl || place.placeUrl || "";

          // Pre-website duplicate check (catches same brand across different GTA cities, same domain, or same phone!)
          const preDupReason = findDuplicateBeforeWebsite(
            shopName,
            shopAddress,
            mapsPhone,
            placeUrl,
            mapsData.website || ""
          );
          if (preDupReason) {
            sessionSkipped++;
            recordSeenPlace(place.key, placeUrl, shopName, false);
            addActivity("SKIP", "skip", shopName, preDupReason);
            updateProgressBar(jobSaved, targetLeads, sessionAdded, sessionSkipped);
            continue;
          }

          // Check Address (100% Must) BEFORE opening website
          if (settings.requireMustFields && !shopAddress) {
            sessionSkipped++;
            recordSeenPlace(place.key, placeUrl, shopName);
            skipped.unshift({
              name: shopName,
              phone: mapsPhone,
              email: "",
              facebook: U.normalizeFacebookUrl(mapsData.facebook || ""),
              address: "",
              website: mapsData.website || "",
              placeUrl,
              reason: "Missing Address (100% Must)"
            });
            saveData();
            renderSkippedTable();
            addActivity("SKIP", "skip", shopName, "Missing Address (100% Must)");
            updateProgressBar(jobSaved, targetLeads, sessionAdded, sessionSkipped);
            continue;
          }

          // Check Strict Location BEFORE opening website
          if (settings.strictLocation && job.location) {
            const locCheck = U.matchesStrictLocation(shopAddress, job.location, settings.extraCities);
            if (!locCheck.match) {
              sessionSkipped++;
              recordSeenPlace(place.key, placeUrl, shopName);
              skipped.unshift({
                name: shopName,
                phone: mapsPhone,
                email: "",
                facebook: U.normalizeFacebookUrl(mapsData.facebook || ""),
                address: shopAddress,
                website: mapsData.website || "",
                placeUrl,
                reason: locCheck.reason || "Outside strict location"
              });
              saveData();
              renderSkippedTable();
              addActivity("SKIP", "skip", shopName, `${locCheck.reason} — ${shopAddress}`);
              updateProgressBar(jobSaved, targetLeads, sessionAdded, sessionSkipped);
              continue;
            }
          }

          // STAGE 3: Website-First Scan (with compact per-run cache so NO website is ever opened twice!)
          const cleanWebsite = U.unwrapGoogleRedirect(mapsData.website || "");
          let websiteData = null;

          if (settings.websiteFirst && U.isScannableWebsite(cleanWebsite)) {
            const webKey = normalizeWebsiteKey(cleanWebsite);
            const host = shortHost(cleanWebsite);
            setPipelineStage("website");

            if (websiteCache.has(webKey)) {
              websiteData = websiteCache.get(webKey);
              setTrackerStatus(
                `${jobLabel.toUpperCase()} · ${shopCounter}`,
                shopName,
                `Reused cached scan for ${host} (instant)`
              );
              addActivity("WEB", "web", shopName, `Reused cached website data for ${host}`);
            } else {
              setTrackerStatus(
                `${jobLabel.toUpperCase()} · ${shopCounter}`,
                shopName,
                `Opening website ${host} to grab Phone, Email & Facebook...`
              );
              addActivity("WEB", "web", shopName, `Scanning website ${host} (Phone / Email / Facebook)...`);

              const scanResp = await sendBg({
                type: "GMAPS_SCAN_WEBSITE",
                url: cleanWebsite,
                checkContactPage: settings.checkContactPage
              });

              if (scanResp && scanResp.scanned) {
                websiteData = scanResp;
                setWebsiteCache(websiteCache, webKey, compactScanPayload(scanResp));
              } else {
                const errText = (scanResp && scanResp.error) || "";
                if (!stopRequested && !isTransientWorkerError(errText)) {
                  setWebsiteCache(websiteCache, webKey, null);
                }
                if (errText) {
                  addActivity("WEB", "skip", shopName, `${host}: ${errText} → using Maps data`);
                }
              }
            }
          }

          if (stopRequested) break;

          // STAGE 4: Merge & Save Row
          setPipelineStage("save");
          const merged = U.mergeLeadData(mapsData, websiteData, { preferOntario });
          merged.niche = job.category;
          merged.searchLocation = job.location;

          if (settings.requireMustFields && (!merged.phone || !merged.address)) {
            sessionSkipped++;
            recordSeenPlace(place.key, placeUrl, merged.name || shopName);
            const reason = !merged.phone ? "Missing Phone (100% Must)" : "Missing Address (100% Must)";
            skipped.unshift({ ...merged, reason });
            saveData();
            renderSkippedTable();
            addActivity("SKIP", "skip", merged.name || shopName, reason);
            updateProgressBar(jobSaved, targetLeads, sessionAdded, sessionSkipped);
            continue;
          }

          const postDupReason = findDuplicateReason(merged);
          if (postDupReason) {
            sessionSkipped++;
            recordSeenPlace(place.key, placeUrl, merged.name || shopName, false);
            addActivity("SKIP", "skip", merged.name, postDupReason);
            updateProgressBar(jobSaved, targetLeads, sessionAdded, sessionSkipped);
            continue;
          }

          leads.push(merged);
          sessionAdded++;
          jobSaved++;
          recordSeenPlace(place.key, placeUrl, merged.name || shopName, true, merged);
          saveData();
          renderLeadsTable(leads.length - 1);
          els.leadsWrap.scrollTop = els.leadsWrap.scrollHeight;

          const flags = [
            merged.phone ? `Phone ✓` : "",
            merged.email ? `Email ✓` : "",
            merged.facebook ? `FB ✓` : "",
            `[${merged.source}]`
          ]
            .filter(Boolean)
            .join(" · ");

          setTrackerStatus(
            `${jobLabel.toUpperCase()} · ${jobSaved}/${targetLeads} NEW`,
            `Saved #${leads.length}: ${merged.name}`,
            flags
          );
          setTabTitle(`(${jobSaved}/${targetLeads}) ✓${sessionAdded} — GMaps Puller`);
          addActivity("SAVED", "ok", `#${leads.length} ${merged.name}`, flags);
          updateProgressBar(jobSaved, targetLeads, sessionAdded, sessionSkipped);

          if (!stopRequested && jobSaved < targetLeads && i < places.length - 1 && settings.delayMs > 0) {
            await backgroundSafeSleep(settings.delayMs);
          }
        } catch (shopErr) {
          sessionSkipped++;
          const msg = shopErr && shopErr.message ? shopErr.message : String(shopErr);
          addActivity("ERROR", "err", placeLabel, `Unexpected shop error (${msg}) — continuing`);
          updateProgressBar(i + 1, places.length, sessionAdded, sessionSkipped);
        }
      }
    }
  } finally {
    await sendBg({ type: "GMAPS_CLOSE_WORKER_TABS", restoreFocus: false });
    stopKeepalive();
    stopTimer();
    isRunning = false;
    setControlsLocked(false);

    if (blockedReason) {
      setPipelineStage("idle");
      setTabTitle(`Paused — Verification Needed (${leads.length}) — GMaps Puller`);
      setTrackerStatus(
        "PAUSED BY GOOGLE",
        `Paused — ${blockedReason}`,
        `Saved ${sessionAdded} new lead${sessionAdded === 1 ? "" : "s"} (${leads.length} total). Open Google Maps to clear verification, then click Start Puller.`,
        true
      );
      setBadge(`Paused: ${blockedReason}`, "error");
      addActivity("PAUSED", "err", "Google Verification", blockedReason);
    } else if (stopRequested) {
      setPipelineStage("idle");
      setTabTitle(`Stopped (${leads.length}) — GMaps Puller`);
      setTrackerStatus(
        "STOPPED",
        `Stopped — ${sessionAdded} new lead${sessionAdded === 1 ? "" : "s"} saved`,
        `Total in table: ${leads.length} · Skipped this run: ${sessionSkipped}. Click "Copy All for Google Sheets" anytime.`,
        true
      );
      setBadge(`Stopped (${sessionAdded} added · ${leads.length} total)`, "neutral");
      addActivity("STOP", "skip", "Run Stopped", `Saved ${sessionAdded} leads, skipped ${sessionSkipped}.`);
    } else {
      setPipelineStage("done");
      setTabTitle(`✓ Done (${leads.length}) — GMaps Puller`);
      setTrackerStatus(
        "COMPLETED",
        `Finished! +${sessionAdded} new lead${sessionAdded === 1 ? "" : "s"} pulled`,
        `Total ready for Google Sheets: ${leads.length} leads · Skipped this run: ${sessionSkipped}.`,
        false
      );
      setBadge(
        `Finished! +${sessionAdded} leads (${leads.length} total)`,
        sessionAdded > 0 ? "success" : "neutral"
      );
      addActivity("DONE", "ok", "All Searches Complete", `+${sessionAdded} saved, ${sessionSkipped} skipped.`);
    }
  }
}

function downloadCsvFile(csvText, filename) {
  const blob = new Blob(["\uFEFF" + csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function syncUiFromSettings() {
  els.categoryInput.value = settings.category || "";
  els.locationInput.value = settings.location || "";
  els.batchTa.value = settings.batchText || "";
  els.batchDefaultLoc.value = settings.batchDefaultLoc || "";
  els.maxResults.value = String(settings.maxResults || 60);
  els.delayMs.value = String(settings.delayMs || 900);
  els.extraCities.value = settings.extraCities || "";
  els.strictLocCb.checked = settings.strictLocation !== false;
  els.requireMustCb.checked = settings.requireMustFields !== false;
  els.websiteFirstCb.checked = settings.websiteFirst !== false;
  els.contactPageCb.checked = settings.checkContactPage !== false;
  els.bgSafeCb.checked = settings.backgroundSafe !== false;
  els.focusMapsCb.checked = Boolean(settings.focusMaps);
  els.includeHeaderCb.checked = Boolean(settings.includeHeader);
  setMode(settings.mode);
}

function applyQuickLaunch(ql) {
  if (!ql || typeof ql !== "object") return;
  chrome.storage.local.remove(QUICK_LAUNCH_KEY);
  if (isRunning) {
    addActivity("INFO", "skip", "Quick Launch", "A run is already active — stop it before launching a new search.");
    return;
  }
  if (typeof ql.category === "string" && ql.category) {
    settings.category = ql.category;
    els.categoryInput.value = ql.category;
  }
  if (typeof ql.location === "string") {
    settings.location = ql.location;
    els.locationInput.value = ql.location;
  }
  setMode("single");
  saveSettings();
  if (ql.autoStart && !isRunning) {
    runPuller();
  }
}

function isNewerSemver(remoteVer, localVer) {
  const r = String(remoteVer || "").split(".").map((n) => parseInt(n, 10) || 0);
  const l = String(localVer || "").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(r.length, l.length);
  for (let i = 0; i < len; i++) {
    const rv = r[i] || 0;
    const lv = l[i] || 0;
    if (rv > lv) return true;
    if (rv < lv) return false;
  }
  return false;
}

async function checkForExtensionUpdate() {
  try {
    const manifest = chrome.runtime && chrome.runtime.getManifest ? chrome.runtime.getManifest() : null;
    const localVer = (manifest && manifest.version) || "0.0.0";
    const resp = await fetch(REMOTE_MANIFEST_URL, { cache: "no-store" });
    if (!resp || !resp.ok) return;
    const remote = await resp.json();
    const remoteVer = remote && remote.version ? String(remote.version).trim() : "";
    if (remoteVer && isNewerSemver(remoteVer, localVer) && els.updatePill) {
      els.updatePill.textContent = `⬆ Update v${remoteVer} Available`;
      els.updatePill.href = RELEASES_URL;
      els.updatePill.classList.remove("hidden");
    }
  } catch (_) {
    // Silent ignore when offline or blocked
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  els.liveDot = document.getElementById("live-dot");
  els.badge = document.getElementById("status-badge");
  els.updatePill = document.getElementById("update-pill");
  els.nowKicker = document.getElementById("now-kicker");
  els.nowTitle = document.getElementById("now-title");
  els.nowDetail = document.getElementById("now-detail");
  els.stage_search = document.getElementById("stage-search");
  els.stage_place = document.getElementById("stage-place");
  els.stage_website = document.getElementById("stage-website");
  els.stage_save = document.getElementById("stage-save");
  els.progressFill = document.getElementById("progress-fill");
  els.progressPct = document.getElementById("progress-pct");
  els.progressRatio = document.getElementById("progress-ratio");
  els.progressSaved = document.getElementById("progress-saved");
  els.progressSkipped = document.getElementById("progress-skipped");
  els.progressTimer = document.getElementById("progress-timer");

  els.modeSingleBtn = document.getElementById("mode-single-btn");
  els.modeBatchBtn = document.getElementById("mode-batch-btn");
  els.singlePanel = document.getElementById("single-mode-panel");
  els.batchPanel = document.getElementById("batch-mode-panel");
  els.categoryInput = document.getElementById("category-input");
  els.locationInput = document.getElementById("location-input");
  els.batchTa = document.getElementById("batch-ta");
  els.batchDefaultLoc = document.getElementById("batch-default-loc");
  els.maxResults = document.getElementById("max-results");
  els.delayMs = document.getElementById("delay-ms");
  els.extraCities = document.getElementById("extra-cities");
  els.strictLocCb = document.getElementById("strict-loc-cb");
  els.requireMustCb = document.getElementById("require-must-cb");
  els.websiteFirstCb = document.getElementById("website-first-cb");
  els.contactPageCb = document.getElementById("contact-page-cb");
  els.bgSafeCb = document.getElementById("bg-safe-cb");
  els.focusMapsCb = document.getElementById("focus-maps-cb");
  els.includeHeaderCb = document.getElementById("include-header-cb");
  els.startBtn = document.getElementById("start-btn");
  els.stopBtn = document.getElementById("stop-btn");

  els.logList = document.getElementById("log-list");
  els.activityCount = document.getElementById("activity-count");
  els.toggleActivityBtn = document.getElementById("toggle-activity-btn");

  els.copyAllBtn = document.getElementById("copy-all-btn");
  els.copyNewBtn = document.getElementById("copy-new-btn");
  els.exportCsvBtn = document.getElementById("export-csv-btn");
  els.clearBtn = document.getElementById("clear-btn");
  els.resetSeenBtn = document.getElementById("reset-seen-btn");
  els.viewLeadsBtn = document.getElementById("view-leads-btn");
  els.viewSkippedBtn = document.getElementById("view-skipped-btn");
  els.validCount = document.getElementById("valid-count");
  els.skippedCount = document.getElementById("skipped-count");
  els.statTotal = document.getElementById("stat-total");
  els.statEmail = document.getElementById("stat-email");
  els.statFb = document.getElementById("stat-fb");
  els.statWeb = document.getElementById("stat-web");
  els.statSkip = document.getElementById("stat-skip");
  els.leadsWrap = document.getElementById("leads-table-wrap");
  els.skippedWrap = document.getElementById("skipped-table-wrap");
  els.leadsTbody = document.getElementById("leads-tbody");
  els.skippedTbody = document.getElementById("skipped-tbody");

  const pendingQuickLaunch = await loadState();
  syncUiFromSettings();
  renderLeadsTable();
  renderSkippedTable();
  checkForExtensionUpdate();

  // Activity feed expand/collapse
  els.toggleActivityBtn.addEventListener("click", () => {
    const expanded = els.logList.classList.toggle("expanded");
    els.toggleActivityBtn.textContent = expanded ? "Compact" : "Expand";
  });

  // Mode & view switching
  els.modeSingleBtn.addEventListener("click", () => setMode("single"));
  els.modeBatchBtn.addEventListener("click", () => setMode("batch"));
  els.viewLeadsBtn.addEventListener("click", () => setView("leads"));
  els.viewSkippedBtn.addEventListener("click", () => setView("skipped"));

  // Persist inputs
  els.categoryInput.addEventListener("input", () => {
    settings.category = els.categoryInput.value;
    saveSettings();
  });
  els.locationInput.addEventListener("input", () => {
    settings.location = els.locationInput.value;
    saveSettings();
  });
  els.batchTa.addEventListener("input", () => {
    settings.batchText = els.batchTa.value;
    saveSettings();
  });
  els.batchDefaultLoc.addEventListener("input", () => {
    settings.batchDefaultLoc = els.batchDefaultLoc.value;
    saveSettings();
  });
  els.maxResults.addEventListener("change", () => {
    settings.maxResults = parseInt(els.maxResults.value, 10) || 60;
    saveSettings();
  });
  els.delayMs.addEventListener("change", () => {
    settings.delayMs = parseInt(els.delayMs.value, 10) || 900;
    saveSettings();
  });
  els.extraCities.addEventListener("input", () => {
    settings.extraCities = els.extraCities.value;
    saveSettings();
  });
  els.strictLocCb.addEventListener("change", () => {
    settings.strictLocation = els.strictLocCb.checked;
    saveSettings();
  });
  els.requireMustCb.addEventListener("change", () => {
    settings.requireMustFields = els.requireMustCb.checked;
    saveSettings();
  });
  els.websiteFirstCb.addEventListener("change", () => {
    settings.websiteFirst = els.websiteFirstCb.checked;
    saveSettings();
  });
  els.contactPageCb.addEventListener("change", () => {
    settings.checkContactPage = els.contactPageCb.checked;
    saveSettings();
  });
  els.bgSafeCb.addEventListener("change", () => {
    settings.backgroundSafe = els.bgSafeCb.checked;
    saveSettings();
  });
  els.focusMapsCb.addEventListener("change", () => {
    settings.focusMaps = els.focusMapsCb.checked;
    saveSettings();
  });
  els.includeHeaderCb.addEventListener("change", () => {
    settings.includeHeader = els.includeHeaderCb.checked;
    saveSettings();
  });

  // Start / Stop
  els.startBtn.addEventListener("click", runPuller);
  els.stopBtn.addEventListener("click", async () => {
    stopRequested = true;
    els.stopBtn.disabled = true;
    setBadge("Stopping...", "working");
    setTrackerStatus("STOPPING", "Stopping after current action...", "Closing worker tabs safely...");
    await sendBg({ type: "GMAPS_STOP_SCROLL" });
  });

  // Copy All for Google Sheets
  els.copyAllBtn.addEventListener("click", async () => {
    const tsv = U.leadsToTsv(leads, settings.includeHeader);
    const ok = await copyTextToClipboard(tsv);
    if (ok) {
      copiedCount = leads.length;
      updateStatsAndButtons();
      els.copyAllBtn.textContent = `Copied ${leads.length} Rows ✓ — Press Ctrl+V in Google Sheets!`;
      els.copyAllBtn.classList.add("copied");
      if (copyAllResetTimer) clearTimeout(copyAllResetTimer);
      copyAllResetTimer = setTimeout(() => {
        copyAllResetTimer = null;
        els.copyAllBtn.classList.remove("copied");
        updateStatsAndButtons();
      }, 2400);
    }
  });

  // Copy New Only
  els.copyNewBtn.addEventListener("click", async () => {
    const newLeads = leads.slice(copiedCount);
    if (newLeads.length === 0) return;
    const tsv = U.leadsToTsv(newLeads, settings.includeHeader);
    const ok = await copyTextToClipboard(tsv);
    if (ok) {
      const n = newLeads.length;
      copiedCount = leads.length;
      updateStatsAndButtons();
      els.copyNewBtn.textContent = `Copied ${n} New ✓`;
      els.copyNewBtn.classList.add("copied");
      if (copyNewResetTimer) clearTimeout(copyNewResetTimer);
      copyNewResetTimer = setTimeout(() => {
        copyNewResetTimer = null;
        els.copyNewBtn.classList.remove("copied");
        updateStatsAndButtons();
      }, 2200);
    }
  });

  // Export CSV
  els.exportCsvBtn.addEventListener("click", () => {
    if (leads.length === 0) return;
    const csv = U.leadsToCsv(leads);
    const slug = (settings.category || "gmaps-leads")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadCsvFile(csv, `${slug || "gmaps-leads"}-${dateStr}.csv`);
  });

  // Clear Table (keeps remembered seen history so next pull continues from NEW shops!)
  els.clearBtn.addEventListener("click", () => {
    if (isRunning) return;
    leads = [];
    skipped = [];
    copiedCount = 0;
    logEntries.length = 0;
    saveData();
    renderLeadsTable();
    renderSkippedTable();
    renderLogs();
    setPipelineStage("idle");
    updateProgressBar(0, 0, 0, 0);
    els.progressTimer.textContent = "00:00";
    const remembered = Math.max(seenKeys.size, seenNames.size);
    setTrackerStatus(
      "TABLE CLEARED",
      "Ready for next batch of NEW leads",
      remembered > 0
        ? `Remembering ${remembered} already-pulled shops — next run will automatically skip them and pull NEW ones.`
        : "Cleared table & logs.",
      true
    );
    setBadge("Table Cleared", "neutral");
  });

  // Reset Seen History (forgets remembered shops & brands so user can re-pull from #1)
  els.resetSeenBtn.addEventListener("click", () => {
    if (isRunning) return;
    seenKeys.clear();
    seenNames.clear();
    seenBrands.clear();
    seenDomains.clear();
    seenPhones.clear();
    saveSeenHistory();
    updateResetSeenButton();
    addActivity("INFO", "run", "Seen History Reset", "Cleared remembered shops & brands — next run will start fresh from #1.");
    setBadge("Seen History Reset", "neutral");
  });

  // Delegated row actions
  els.leadsTbody.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const idx = parseInt(btn.getAttribute("data-idx"), 10);
    const action = btn.getAttribute("data-action");
    if (isNaN(idx) || idx < 0 || idx >= leads.length) return;

    if (action === "copy-row") {
      const tsv = U.leadsToTsv([leads[idx]], false);
      const ok = await copyTextToClipboard(tsv);
      btn.textContent = ok ? "Copied ✓" : "Err";
      setTimeout(() => (btn.textContent = "Copy"), 1400);
    } else if (action === "del-row") {
      leads.splice(idx, 1);
      if (idx < copiedCount) copiedCount = Math.max(0, copiedCount - 1);
      if (copiedCount > leads.length) copiedCount = leads.length;
      saveData();
      renderLeadsTable();
    }
  });

  // Delegated Skipped action
  els.skippedTbody.addEventListener("click", (e) => {
    const btn = e.target.closest('button[data-action="force-add"]');
    if (!btn) return;
    const idx = parseInt(btn.getAttribute("data-idx"), 10);
    if (isNaN(idx) || idx < 0 || idx >= skipped.length) return;

    const item = skipped.splice(idx, 1)[0];
    let addedIdx = -1;
    if (item && !isDuplicateLead(item)) {
      leads.push({
        name: item.name || "",
        phone: item.phone || "",
        email: item.email || "",
        facebook: item.facebook || "",
        address: item.address || "",
        website: item.website || "",
        placeUrl: item.placeUrl || "",
        source: "Manual Add"
      });
      addedIdx = leads.length - 1;
    }
    saveData();
    renderLeadsTable(addedIdx);
    renderSkippedTable();
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && isRunning && runStartTime > 0 && els.progressTimer) {
      els.progressTimer.textContent = formatElapsed(Date.now() - runStartTime);
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "QUICK_LAUNCH_TRIGGER" && msg.quickLaunch) {
      applyQuickLaunch(msg.quickLaunch);
    }
  });

  if (pendingQuickLaunch) {
    applyQuickLaunch(pendingQuickLaunch);
  }
});
