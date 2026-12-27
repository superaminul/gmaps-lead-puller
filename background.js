// Background Service Worker for Google Maps Lead Puller (MV3 v1.0.4)
// Hardened for reliable long-running background execution in Opera GX & Chrome:
//   - Keepalive port prevents MV3 service worker suspension & cleans up worker tabs if dashboard closes
//   - Session storage preserves worker tab IDs across any worker restarts
//   - autoDiscardable: false prevents Opera GX / Chrome Tab Snoozer from killing runner or worker tabs
//   - Background-Safe Mode runs without ever stealing tab/window focus while user uses other tabs/apps
//   - GMAPS_SLEEP runs delays in the service worker so background-tab timer clamping never stalls runs

const SESSION_TABS_KEY = "gmaps_worker_tabs_v1";

let mapsTabId = null;
let placeFallbackTabId = null;
let websiteTabId = null;
let activeRunnerPort = null;
let stopScrollRequested = false;

const recentlyRemovedTabIds = new Set();

function markTabRemoved(tabId) {
  if (!tabId) return;
  recentlyRemovedTabIds.add(tabId);
  if (recentlyRemovedTabIds.size > 100) {
    const oldest = recentlyRemovedTabIds.values().next().value;
    recentlyRemovedTabIds.delete(oldest);
  }
}

async function persistWorkerTabIds() {
  try {
    if (chrome.storage && chrome.storage.session) {
      await chrome.storage.session.set({
        [SESSION_TABS_KEY]: { mapsTabId, placeFallbackTabId, websiteTabId }
      });
    }
  } catch (_) {}
}

async function hydrateWorkerTabIds() {
  try {
    if (chrome.storage && chrome.storage.session) {
      const res = await chrome.storage.session.get([SESSION_TABS_KEY]);
      const data = res && res[SESSION_TABS_KEY];
      if (data) {
        if (!mapsTabId && data.mapsTabId && !recentlyRemovedTabIds.has(data.mapsTabId)) {
          mapsTabId = data.mapsTabId;
        }
        if (!placeFallbackTabId && data.placeFallbackTabId && !recentlyRemovedTabIds.has(data.placeFallbackTabId)) {
          placeFallbackTabId = data.placeFallbackTabId;
        }
        if (!websiteTabId && data.websiteTabId && !recentlyRemovedTabIds.has(data.websiteTabId)) {
          websiteTabId = data.websiteTabId;
        }
      }
    }
  } catch (_) {}
}

async function protectTabFromDiscard(tabId) {
  if (!tabId) return;
  try {
    await chrome.tabs.update(tabId, { autoDiscardable: false });
  } catch (_) {
    // Ignore if browser doesn't allow updating this tab
  }
}

// Keepalive connection from runner.html while a pull is active
chrome.runtime.onConnect.addListener((port) => {
  if (!port || port.name !== "gmaps_runner_keepalive") return;
  activeRunnerPort = port;

  const runnerTabId = port.sender && port.sender.tab ? port.sender.tab.id : null;
  if (runnerTabId) {
    protectTabFromDiscard(runnerTabId);
  }
  // Pre-hydrate worker tab IDs so disconnect cleanup works even after a service worker restart
  hydrateWorkerTabIds().catch(() => {});

  port.onMessage.addListener((msg) => {
    if (msg && msg.type === "PING") {
      try {
        port.postMessage({ type: "PONG", ts: Date.now() });
      } catch (_) {}
    }
  });

  port.onDisconnect.addListener(() => {
    if (activeRunnerPort === port) {
      activeRunnerPort = null;
      // If user closed the dashboard tab mid-run, clean up any open worker tabs
      handleCloseWorkerTabs(null, false).catch(() => {});
    }
  });
});

chrome.tabs.onRemoved.addListener((removedId) => {
  markTabRemoved(removedId);
  let changed = false;
  if (removedId === mapsTabId) {
    mapsTabId = null;
    changed = true;
  }
  if (removedId === placeFallbackTabId) {
    placeFallbackTabId = null;
    changed = true;
  }
  if (removedId === websiteTabId) {
    websiteTabId = null;
    changed = true;
  }
  if (changed) {
    persistWorkerTabIds();
    return;
  }

  // Even after a service worker restart before hydration, prune removedId from session storage
  if (chrome.storage && chrome.storage.session) {
    chrome.storage.session
      .get([SESSION_TABS_KEY])
      .then((res) => {
        const data = res && res[SESSION_TABS_KEY];
        if (!data) return;
        let sessionChanged = false;
        const next = { ...data };
        if (next.mapsTabId === removedId) {
          next.mapsTabId = null;
          sessionChanged = true;
        }
        if (next.placeFallbackTabId === removedId) {
          next.placeFallbackTabId = null;
          sessionChanged = true;
        }
        if (next.websiteTabId === removedId) {
          next.websiteTabId = null;
          sessionChanged = true;
        }
        if (sessionChanged) {
          return chrome.storage.session.set({ [SESSION_TABS_KEY]: next });
        }
      })
      .catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  const originTabId = sender && sender.tab ? sender.tab.id : null;
  const originWindowId = sender && sender.tab ? sender.tab.windowId : null;
  const safeSendResponse = (payload) => {
    try {
      sendResponse(payload);
    } catch (_) {}
  };

  if (message.type === "OPEN_RUNNER") {
    handleOpenRunner(message.quickLaunch || null)
      .then(() => safeSendResponse({ ok: true }))
      .catch((err) => safeSendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (message.type === "GMAPS_SLEEP") {
    const ms = Math.min(10000, Math.max(0, parseInt(message.ms, 10) || 0));
    sleep(ms).then(() => safeSendResponse({ ok: true }));
    return true;
  }

  if (message.type === "GMAPS_DISCOVER_PLACES") {
    hydrateWorkerTabIds()
      .then(() => handleDiscoverPlaces(message, originTabId, originWindowId))
      .then((res) => safeSendResponse(res))
      .catch((err) => safeSendResponse({ ok: false, error: err && err.message ? err.message : String(err), places: [] }));
    return true;
  }

  if (message.type === "GMAPS_STOP_SCROLL") {
    hydrateWorkerTabIds()
      .then(() => handleStopScroll())
      .then(() => safeSendResponse({ ok: true }))
      .catch(() => safeSendResponse({ ok: false }));
    return true;
  }

  if (message.type === "GMAPS_EXTRACT_PLACE") {
    hydrateWorkerTabIds()
      .then(() => handleExtractPlace(message, originTabId, originWindowId))
      .then((res) => safeSendResponse(res))
      .catch((err) => safeSendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (message.type === "GMAPS_SCAN_WEBSITE") {
    hydrateWorkerTabIds()
      .then(() => handleScanWebsiteWithHardTimeout(message, originWindowId))
      .then((res) => safeSendResponse(res))
      .catch((err) =>
        safeSendResponse({
          ok: false,
          scanned: false,
          error: err && err.message ? err.message : String(err)
        })
      );
    return true;
  }

  if (message.type === "GMAPS_CLOSE_WORKER_TABS") {
    handleCloseWorkerTabs(originTabId, Boolean(message.restoreFocus))
      .then(() => safeSendResponse({ ok: true }))
      .catch(() => safeSendResponse({ ok: true }));
    return true;
  }

  return false;
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout(promise, timeoutMs, fallbackValue) {
  let timer = null;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallbackValue), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

async function handleOpenRunner(quickLaunch) {
  if (quickLaunch) {
    await chrome.storage.local.set({ gmaps_quick_launch: quickLaunch });
  }
  const runnerUrl = chrome.runtime.getURL("runner.html");
  const existing = await chrome.tabs.query({ url: runnerUrl });
  if (existing && existing.length > 0 && existing[0].id) {
    await protectTabFromDiscard(existing[0].id);
    await chrome.tabs.update(existing[0].id, { active: true });
    if (existing[0].windowId) {
      try {
        await chrome.windows.update(existing[0].windowId, { focused: true });
      } catch (_) {}
    }
    if (quickLaunch) {
      try {
        await chrome.tabs.sendMessage(existing[0].id, { type: "QUICK_LAUNCH_TRIGGER", quickLaunch });
      } catch (_) {}
    }
    return;
  }
  const created = await chrome.tabs.create({ url: runnerUrl, active: true });
  if (created && created.id) {
    await protectTabFromDiscard(created.id);
  }
}

async function tabExists(tabId) {
  if (!tabId) return false;
  try {
    const t = await chrome.tabs.get(tabId);
    return Boolean(t && t.id);
  } catch {
    return false;
  }
}

async function isTabCurrentlyActive(tabId) {
  if (!tabId) return false;
  try {
    const t = await chrome.tabs.get(tabId);
    return Boolean(t && t.active);
  } catch {
    return false;
  }
}

function createTabLoadWaiter(tabId, timeoutMs = 10000, checkAlreadyComplete = false, expectedUrl = "") {
  let settled = false;
  let timer = null;
  let resolveFn = null;
  let rejectFn = null;

  function cleanup() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.tabs.onRemoved.removeListener(onRemoved);
  }

  function finishResolve(val) {
    if (settled) return;
    settled = true;
    cleanup();
    resolveFn(val);
  }

  function finishReject(err) {
    if (settled) return;
    settled = true;
    cleanup();
    rejectFn(err);
  }

  function onUpdated(updatedId, changeInfo) {
    if (updatedId !== tabId) return;
    if (changeInfo && changeInfo.status === "complete") {
      finishResolve("complete");
    }
  }

  function onRemoved(removedId) {
    if (removedId !== tabId) return;
    finishReject(new Error("Worker tab was closed."));
  }

  const promise = new Promise((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;

    timer = setTimeout(() => {
      finishResolve("timeout");
    }, timeoutMs);

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);

    if (checkAlreadyComplete) {
      chrome.tabs
        .get(tabId)
        .then((tab) => {
          if (!tab || !tab.id) {
            finishReject(new Error("Worker tab was closed."));
          } else if (
            tab.status === "complete" &&
            (tab.url !== "about:blank" || expectedUrl === "about:blank")
          ) {
            finishResolve("complete");
          }
        })
        .catch(() => {
          finishReject(new Error("Worker tab was closed."));
        });
    }
  });

  return {
    promise,
    cancel() {
      finishResolve("cancelled");
    }
  };
}

async function createTabSafe(url, active, windowId) {
  const createOpts = { url, active: Boolean(active) };
  if (windowId) createOpts.windowId = windowId;
  try {
    return await chrome.tabs.create(createOpts);
  } catch (err) {
    if (windowId) {
      // Fallback if origin window was closed or cannot host tabs (never steals focus when active is false)
      return await chrome.tabs.create({ url, active: Boolean(active) });
    }
    throw err;
  }
}

async function openOrNavigateTab(existingId, url, active, windowId, timeoutMs, onTabReady, cancelState) {
  if (cancelState && cancelState.aborted) {
    throw new Error("Operation cancelled.");
  }

  const exists = await tabExists(existingId);
  let targetId = existingId;

  if (exists) {
    const waiter = createTabLoadWaiter(targetId, timeoutMs, false, url);
    if (cancelState && Array.isArray(cancelState.cleanups)) {
      cancelState.cleanups.push(waiter.cancel);
    }
    try {
      const updateProps = { url };
      if (active) updateProps.active = true;
      await chrome.tabs.update(targetId, updateProps);
      await protectTabFromDiscard(targetId);
      if (!(await tabExists(targetId))) {
        throw new Error("Worker tab was closed.");
      }
      await waiter.promise;
      if (cancelState && cancelState.aborted) {
        throw new Error("Operation cancelled.");
      }
      return targetId;
    } catch (err) {
      waiter.cancel();
      if (cancelState && cancelState.aborted) {
        throw new Error("Operation cancelled.");
      }
      // If the previously reused worker tab was closed by the user, automatically recover with a fresh tab
      if (await tabExists(targetId)) {
        throw err;
      }
    }
  }

  const created = await createTabSafe(url, active, windowId);
  targetId = created && created.id ? created.id : null;
  if (!targetId) throw new Error("Failed to create browser tab.");
  recentlyRemovedTabIds.delete(targetId);

  const waiter = createTabLoadWaiter(targetId, timeoutMs, true, url);
  if (cancelState && Array.isArray(cancelState.cleanups)) {
    cancelState.cleanups.push(waiter.cancel);
  }
  try {
    if (typeof onTabReady === "function") {
      await onTabReady(targetId);
    }
    await protectTabFromDiscard(targetId);
    await waiter.promise;
    if (cancelState && cancelState.aborted) {
      throw new Error("Operation cancelled.");
    }
    return targetId;
  } catch (err) {
    waiter.cancel();
    throw err;
  }
}

async function injectFileWithRetry(tabId, file, timeoutMs = 5000, cancelState = null) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;

  while (Date.now() < deadline) {
    if (cancelState && cancelState.aborted) {
      throw new Error("Operation cancelled.");
    }
    if (!(await tabExists(tabId))) {
      throw new Error("Worker tab was closed.");
    }
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: [file]
      });
      return true;
    } catch (err) {
      lastErr = err;
      const msg = err && err.message ? err.message : String(err);
      if (/no tab with id|cannot access a chrome|cannot access contents of url|frame with id 0 is showing error page/i.test(msg)) {
        throw err;
      }
      await sleep(160);
    }
  }
  throw lastErr || new Error(`Timed out injecting ${file}`);
}

function ensureEnglishMapsUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!u.searchParams.has("hl")) {
      u.searchParams.set("hl", "en");
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}

async function createMapsHelperWindowTab(url) {
  if (!chrome.windows || typeof chrome.windows.create !== "function") {
    return null;
  }
  try {
    const win = await chrome.windows.create({
      url,
      type: "popup",
      focused: false,
      width: 1024,
      height: 760,
      left: 36,
      top: 36
    });
    const tab = win && Array.isArray(win.tabs) && win.tabs[0] ? win.tabs[0] : null;
    return tab && tab.id ? tab : null;
  } catch (_) {
    return null;
  }
}

async function openOrNavigateMapsTab(existingId, url, backgroundSafe, shouldFocusMaps, windowId, timeoutMs, onTabReady) {
  const exists = await tabExists(existingId);
  if (exists) {
    return await openOrNavigateTab(existingId, url, shouldFocusMaps, windowId, timeoutMs, onTabReady);
  }

  // In Background-Safe Mode, open Maps in a quiet unfocused popup window so the Maps tab stays
  // painted/visible inside its own window (allowing infinite scroll past 12 results!) while
  // NEVER stealing focus from the user's main window or other apps.
  if (backgroundSafe && !shouldFocusMaps) {
    const winTab = await createMapsHelperWindowTab(url);
    if (winTab && winTab.id) {
      const targetId = winTab.id;
      recentlyRemovedTabIds.delete(targetId);
      const waiter = createTabLoadWaiter(targetId, timeoutMs, true, url);
      try {
        if (typeof onTabReady === "function") {
          await onTabReady(targetId);
        }
        await protectTabFromDiscard(targetId);
        await waiter.promise;
        return targetId;
      } catch (err) {
        waiter.cancel();
        throw err;
      }
    }
  }

  return await openOrNavigateTab(null, url, shouldFocusMaps, windowId, timeoutMs, onTabReady);
}

async function handleDiscoverPlaces(message, originTabId, originWindowId) {
  stopScrollRequested = false;
  if (originTabId) {
    protectTabFromDiscard(originTabId);
  }

  const searchUrl = ensureEnglishMapsUrl(message.searchUrl);
  const backgroundSafe = message.backgroundSafe !== false;
  // Never steal focus if backgroundSafe is ON, or if the user switched away from the runner tab!
  const runnerIsFocused = originTabId ? await isTabCurrentlyActive(originTabId) : false;
  const shouldFocusMaps = !backgroundSafe && Boolean(message.focusMaps) && runnerIsFocused;

  const targetTabId = await openOrNavigateMapsTab(
    mapsTabId,
    searchUrl,
    backgroundSafe,
    shouldFocusMaps,
    originWindowId,
    18000,
    async (id) => {
      mapsTabId = id;
      await persistWorkerTabIds();
    }
  );
  mapsTabId = targetTabId;
  await persistWorkerTabIds();

  if (stopScrollRequested) {
    return { ok: true, singlePlace: false, places: [], stopped: true };
  }

  await sleep(1100);

  if (stopScrollRequested) {
    return { ok: true, singlePlace: false, places: [], stopped: true };
  }
  if (!(await tabExists(targetTabId))) {
    return { ok: false, error: "Google Maps worker tab was closed.", places: [] };
  }

  await injectFileWithRetry(targetTabId, "utils.js", 5000);
  await injectFileWithRetry(targetTabId, "maps_extractor.js", 7000);

  const execRes = await chrome.scripting.executeScript({
    target: { tabId: targetTabId },
    args: [
      {
        maxResults: message.maxResults || 60,
        scrollPauseMs: message.scrollPauseMs || 1200,
        skipSponsored: Boolean(message.skipSponsored),
        knownKeys: Array.isArray(message.knownKeys) ? message.knownKeys : [],
        knownNames: Array.isArray(message.knownNames) ? message.knownNames : [],
        knownBrands: Array.isArray(message.knownBrands) ? message.knownBrands : []
      }
    ],
    func: async (opts) => {
      if (!window.GMapsExtractor || typeof window.GMapsExtractor.collectSearchPlaces !== "function") {
        return { ok: false, error: "Maps extractor failed to load.", places: [] };
      }
      return await window.GMapsExtractor.collectSearchPlaces(opts);
    }
  });

  // Only switch back to runner if WE intentionally focused Maps AND user is still on that Maps tab
  if (originTabId && shouldFocusMaps && (await isTabCurrentlyActive(targetTabId))) {
    try {
      await chrome.tabs.update(originTabId, { active: true });
    } catch (_) {}
  }

  const result = execRes && execRes[0] ? execRes[0].result : null;
  if (!result) return { ok: false, error: "Empty response from Google Maps search.", places: [] };
  return result;
}

async function handleStopScroll() {
  stopScrollRequested = true;
  const targetTabId = mapsTabId;
  if (!(await tabExists(targetTabId))) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: targetTabId },
      func: () => {
        window.__gmapsStopRequested = true;
      }
    });
  } catch (_) {}
}

async function handleExtractPlace(message, originTabId, originWindowId) {
  const place = message.place || {
    key: message.key || "",
    name: message.name || "",
    placeUrl: message.placeUrl || ""
  };

  // Strategy 1 (FAST & ZERO FOCUS STEAL): Click card directly inside the open Maps feed tab
  const feedTabId = mapsTabId;
  if (await tabExists(feedTabId)) {
    try {
      await injectFileWithRetry(feedTabId, "maps_extractor.js", 4000);
      const clickRes = await withTimeout(
        chrome.scripting.executeScript({
          target: { tabId: feedTabId },
          args: [place],
          func: async (p) => {
            if (!window.GMapsExtractor || typeof window.GMapsExtractor.clickPlaceInFeedAndExtract !== "function") {
              return { ok: false, needNavigate: true };
            }
            return await window.GMapsExtractor.clickPlaceInFeedAndExtract(p);
          }
        }),
        9500,
        null
      );

      const clicked = clickRes && clickRes[0] ? clickRes[0].result : null;
      if (clicked && clicked.blocked) {
        return clicked;
      }
      if (clicked && clicked.ok && (clicked.name || clicked.address || clicked.phone)) {
        return { ...clicked, method: "feed-click" };
      }
    } catch (_) {
      // Fall through to dedicated background fallback tab
    }
  }

  // Strategy 2 (DEDICATED BACKGROUND FALLBACK TAB): Never steals focus and keeps feed tab intact
  const rawPlaceUrl = String(place.placeUrl || message.placeUrl || "").trim();
  if (!/^https?:\/\//i.test(rawPlaceUrl)) {
    return { ok: false, error: "Missing valid Google Maps place URL." };
  }
  const placeUrl = ensureEnglishMapsUrl(rawPlaceUrl);
  const fallbackTabId = await openOrNavigateTab(
    placeFallbackTabId,
    placeUrl,
    false,
    originWindowId,
    13000,
    async (id) => {
      placeFallbackTabId = id;
      await persistWorkerTabIds();
    }
  );
  placeFallbackTabId = fallbackTabId;
  await persistWorkerTabIds();
  await sleep(500);

  if (!(await tabExists(fallbackTabId))) {
    return { ok: false, error: "Worker tab was closed." };
  }

  await injectFileWithRetry(fallbackTabId, "maps_extractor.js", 6000);

  const execRes = await withTimeout(
    chrome.scripting.executeScript({
      target: { tabId: fallbackTabId },
      args: [place.name || ""],
      func: async (fallbackName) => {
        if (!window.GMapsExtractor || typeof window.GMapsExtractor.extractPlaceDetails !== "function") {
          return { ok: false, error: "Maps place extractor not loaded." };
        }
        return await window.GMapsExtractor.extractPlaceDetails(fallbackName);
      }
    }),
    16000,
    null
  );

  const result = execRes && execRes[0] ? execRes[0].result : null;
  if (!result) return { ok: false, error: "Empty or timed-out place extraction response." };
  return { ...result, method: "direct-url" };
}

async function scanWebsiteTabOnce(tabId, url, timeoutMs, settleMs, windowId, cancelState) {
  if (cancelState && cancelState.aborted) {
    throw new Error("Operation cancelled.");
  }

  const targetTabId = await openOrNavigateTab(
    tabId,
    url,
    false,
    windowId,
    timeoutMs,
    async (id) => {
      websiteTabId = id;
      await persistWorkerTabIds();
    },
    cancelState
  );
  websiteTabId = targetTabId;
  await persistWorkerTabIds();

  if (cancelState && cancelState.aborted) {
    throw new Error("Operation cancelled.");
  }

  await sleep(settleMs);

  if (cancelState && cancelState.aborted) {
    throw new Error("Operation cancelled.");
  }

  const tabInfo = await chrome.tabs.get(targetTabId);
  const finalUrl = (tabInfo && tabInfo.url) || "";
  if (!/^https?:\/\//i.test(finalUrl)) {
    throw new Error("Website failed to load.");
  }

  await injectFileWithRetry(targetTabId, "website_scanner.js", 4000, cancelState);

  if (cancelState && cancelState.aborted) {
    throw new Error("Operation cancelled.");
  }

  const execRes = await chrome.scripting.executeScript({
    target: { tabId: targetTabId },
    func: () => {
      if (!window.GMapsWebsiteScanner || typeof window.GMapsWebsiteScanner.scanPage !== "function") {
        return { scanned: false, error: "Scanner did not initialize." };
      }
      return window.GMapsWebsiteScanner.scanPage();
    }
  });

  return execRes && execRes[0] ? execRes[0].result : { scanned: false };
}

function mergeScanPayloads(home, contact) {
  if (!contact || !contact.scanned) return home;
  return {
    scanned: true,
    url: home.url || contact.url,
    telLinks: [...(home.telLinks || []), ...(contact.telLinks || [])],
    mailtoLinks: [...(home.mailtoLinks || []), ...(contact.mailtoLinks || [])],
    fbLinks: [...(home.fbLinks || []), ...(contact.fbLinks || [])],
    jsonLdPhones: [...(home.jsonLdPhones || []), ...(contact.jsonLdPhones || [])],
    jsonLdEmails: [...(home.jsonLdEmails || []), ...(contact.jsonLdEmails || [])],
    text: `${home.text || ""}\n${contact.text || ""}`,
    rawHtml: `${home.rawHtml || ""}\n${contact.rawHtml || ""}`,
    contactChecked: true
  };
}

function normalizeUrlSimple(raw) {
  try {
    const u = new URL(raw);
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return String(raw || "").trim().toLowerCase();
  }
}

function isSafeHttpContactUrl(raw) {
  const s = String(raw || "").trim();
  if (!/^https?:\/\//i.test(s)) return false;
  try {
    const u = new URL(s);
    if (/\.(?:pdf|zip|rar|7z|exe|dmg|pkg|msi|doc|docx|xls|xlsx|ppt|pptx|jpg|jpeg|png|gif|webp|svg|mp4|mp3|avi|mov)$/i.test(u.pathname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function handleScanWebsite(message, originWindowId, cancelState) {
  const url = String(message.url || "").trim();
  if (!/^https?:\/\//i.test(url)) {
    return { ok: false, scanned: false, error: "Invalid website URL." };
  }

  const checkContactPage = message.checkContactPage !== false;
  const homeScan = await scanWebsiteTabOnce(websiteTabId, url, 8500, 500, originWindowId, cancelState);

  if (cancelState && cancelState.aborted) {
    return { ok: false, scanned: false, error: "Website timed out (using Google Maps fallback)" };
  }

  if (!homeScan || !homeScan.scanned) {
    return { ok: false, scanned: false, error: "Website scan returned empty." };
  }

  const hasQuickEmail =
    (homeScan.mailtoLinks && homeScan.mailtoLinks.length > 0) ||
    (homeScan.jsonLdEmails && homeScan.jsonLdEmails.length > 0) ||
    /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,10}/.test(homeScan.text || "");
  const hasQuickFb =
    (homeScan.fbLinks && homeScan.fbLinks.length > 0) ||
    /(?:facebook\.com|fb\.com)\/[a-zA-Z0-9._\-]+/i.test(homeScan.rawHtml || "");

  const contactUrl = homeScan.contactUrl || "";
  const isDifferentContactPage =
    isSafeHttpContactUrl(contactUrl) &&
    normalizeUrlSimple(contactUrl) !== normalizeUrlSimple(homeScan.url || url);

  if (checkContactPage && isDifferentContactPage && (!hasQuickEmail || !hasQuickFb)) {
    try {
      const contactScan = await scanWebsiteTabOnce(
        websiteTabId,
        contactUrl,
        6500,
        450,
        originWindowId,
        cancelState
      );
      return { ok: true, ...mergeScanPayloads(homeScan, contactScan) };
    } catch (_) {
      return { ok: true, ...homeScan };
    }
  }

  return { ok: true, ...homeScan };
}

async function handleScanWebsiteWithHardTimeout(message, originWindowId) {
  const HARD_TIMEOUT_MS = 17000;
  const cancelState = { aborted: false, cleanups: [] };
  let timer = null;

  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => {
      cancelState.aborted = true;
      for (const fn of cancelState.cleanups) {
        try {
          fn();
        } catch (_) {}
      }
      cancelState.cleanups.length = 0;
      resolve({ ok: false, scanned: false, error: "Website timed out (using Google Maps fallback)" });
    }, HARD_TIMEOUT_MS);
  });

  try {
    return await Promise.race([
      handleScanWebsite(message, originWindowId, cancelState),
      timeoutPromise
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

async function handleCloseWorkerTabs(originTabId, restoreFocus) {
  await hydrateWorkerTabIds();
  const ids = [mapsTabId, placeFallbackTabId, websiteTabId].filter(Boolean);
  mapsTabId = null;
  placeFallbackTabId = null;
  websiteTabId = null;
  await persistWorkerTabIds();

  const uniqueIds = Array.from(new Set(ids));
  for (const id of uniqueIds) {
    if (await tabExists(id)) {
      try {
        await chrome.tabs.remove(id);
      } catch (_) {}
    }
  }

  // Never yank user's focus unless restoreFocus was explicitly requested
  if (originTabId && restoreFocus) {
    try {
      await chrome.tabs.update(originTabId, { active: true });
    } catch (_) {}
  }
}
