const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const U = require("../utils.js");

const ROOT = path.resolve(__dirname, "..");

test("Expected Issue: Facebook XMLNS 2008/fbml, reels, trackers & Google redirect unwrapping", () => {
  const htmlJunk = `
    <html xmlns:fb="http://www.facebook.com/2008/fbml">
      <a href="https://www.facebook.com/v3.0/dialog/share">Share</a>
      <a href="https://www.facebook.com/reels/123456789/">Reel</a>
      <a href="https://www.facebook.com/tr?id=999999&ev=PageView">Pixel</a>
      <a href="https://www.facebook.com/wix">Wix</a>
      <a href="https://www.google.com/url?q=https://m.facebook.com/AutoTintGTA/?mibextid=abc">Real Page</a>
    </html>
  `;
  const links = U.extractFacebookLinksFromData([], htmlJunk);
  assert.deepEqual(links, ["https://www.facebook.com/AutoTintGTA"]);

  assert.equal(
    U.normalizeFacebookUrl("https://m.facebook.com/profile.php?id=100083726192011&mibextid=LQQJ4d"),
    "https://www.facebook.com/profile.php?id=100083726192011"
  );
  assert.equal(
    U.normalizeFacebookUrl("https://www.facebook.com/p/GTA-Dashcam-Install-100063728192/"),
    "https://www.facebook.com/p/GTA-Dashcam-Install-100063728192"
  );
  assert.equal(U.normalizeFacebookUrl("http://www.facebook.com/2008/fbml"), "");
  assert.equal(U.normalizeFacebookUrl("https://www.facebook.com/v2.12"), "");
});

test("Expected Issue: Never opens downloadable PDFs/ZIPs/images or social-only URLs as websites", () => {
  assert.equal(U.isScannableWebsite("https://gtadashcam.ca/brochure.pdf"), false);
  assert.equal(U.isScannableWebsite("https://gtadashcam.ca/price-list.PDF"), false);
  assert.equal(U.isScannableWebsite("https://gtadashcam.ca/archive.zip"), false);
  assert.equal(U.isScannableWebsite("https://gtadashcam.ca/photo.jpg"), false);
  assert.equal(U.isScannableWebsite("https://www.instagram.com/gtadashcam/"), false);
  assert.equal(U.isScannableWebsite("https://www.facebook.com/gtadashcam/"), false);
  assert.equal(U.isScannableWebsite("https://www.yelp.ca/biz/gta-dashcam"), false);
  assert.equal(U.isScannableWebsite("javascript:void(0)"), false);
  assert.equal(U.isScannableWebsite("https://www.gtadashcam.ca/"), true);
  assert.equal(U.isScannableWebsite("http://gtadashcam.ca/contact"), true);
});

test("Expected Issue: Multi-recipient mailto, percent-encoded emails, and hidden icon glyphs", () => {
  const emails = U.extractEmailsFromData(
    "Reach us: \u200B%20sales%40torontodash.ca or a1b2c3d4e5f6a1b2c3d4e5f6a1b2@sentry.io or no-reply@torontodash.ca",
    ["mailto:INFO@TORONTODASH.CA;booking@torontodash.ca?subject=Install"],
    [],
    "https://torontodash.ca"
  );
  assert.equal(emails[0], "info@torontodash.ca");
  assert.ok(emails.includes("booking@torontodash.ca"));
  assert.ok(!emails.some((e) => e.includes("sentry")));
  assert.ok(!emails.some((e) => e.includes("no-reply")));

  const cleanedAddr = U.normalizeWhitespace("\uE0C8\u00A0 1234 Steeles Ave W,\u200B Vaughan, ON L4K 1B5");
  assert.equal(cleanedAddr, "1234 Steeles Ave W, Vaughan, ON L4K 1B5");
});

test("Expected Issue: Phone edge cases (icons, NBSP, fake 555-01xx vs real numbers, international)", () => {
  assert.equal(U.formatPhone("\uE0B0\u00A0+1 (647) 812-3490"), "(647) 812-3490");
  assert.equal(U.formatPhone("416-555-0199"), "");
  assert.equal(U.formatPhone("416-555-5555"), "");
  assert.equal(U.formatPhone("000-000-0000"), "");
  assert.equal(U.formatPhone("123-456-7890"), "");
  assert.equal(U.formatPhone("+44 20 7946 0958"), "+44 20 7946 0958");
});

test("Stress Test: 500 leads with messy chars + 100 duplicates -> spotless 5-column Google Sheets TSV & CSV", () => {
  const uniqueLeads = [];
  const seenKeys = new Set();

  for (let i = 1; i <= 500; i++) {
    const area = i % 2 === 0 ? "416" : "647";
    const num = String(2000 + i).slice(-4);
    const lead = {
      name: `Shop\t#${i}\n"Dashcam" Pro`,
      phone: `(${area}) 812-${num}`,
      email: i % 3 === 0 ? `info@shop${i}.ca` : "",
      facebook: i % 4 === 0 ? `https://www.facebook.com/shop${i}` : "",
      address: `${i}00 Yonge St,\r\nToronto, ON M4T 1W5`
    };
    const key = U.getLeadDedupeKey(lead);
    assert.equal(seenKeys.has(key), false);
    seenKeys.add(key);
    uniqueLeads.push(lead);
  }

  // Re-checking 100 duplicates must hit seenKeys every time
  for (let i = 0; i < 100; i++) {
    assert.equal(seenKeys.has(U.getLeadDedupeKey(uniqueLeads[i])), true);
  }

  const tsv = U.leadsToTsv(uniqueLeads, true);
  const tsvLines = tsv.split("\n");
  assert.equal(tsvLines.length, 501);
  for (const line of tsvLines) {
    assert.equal(line.split("\t").length, 5, "Every TSV row must have exactly 5 columns");
  }

  const csv = U.leadsToCsv(uniqueLeads);
  assert.equal(csv.split("\n").length, 501);
  assert.ok(csv.includes('""Dashcam""'));
});

// Helper to run the real background.js inside an isolated VM with mock Chrome MV3 APIs
function createMockBackgroundEnv() {
  let nextTabId = 100;
  const tabs = new Map();
  const sessionStore = {};
  const localStore = {};
  const tabUpdateCalls = [];
  const tabCreateCalls = [];
  const tabRemoveCalls = [];

  const listeners = {
    onConnect: [],
    onMessage: [],
    onUpdated: [],
    onRemoved: []
  };

  let scriptHandler = async () => [{ result: { ok: true } }];

  const chromeMock = {
    storage: {
      session: {
        async set(obj) {
          Object.assign(sessionStore, obj);
        },
        async get(keys) {
          const out = {};
          for (const k of keys) out[k] = sessionStore[k];
          return out;
        }
      },
      local: {
        async set(obj) {
          Object.assign(localStore, obj);
        },
        async get(keys) {
          const out = {};
          for (const k of keys) out[k] = localStore[k];
          return out;
        }
      }
    },
    runtime: {
      getURL: (p) => `chrome-extension://mockid/${p}`,
      onConnect: { addListener: (fn) => listeners.onConnect.push(fn) },
      onMessage: { addListener: (fn) => listeners.onMessage.push(fn) }
    },
    windows: {
      async update() {}
    },
    tabs: {
      onUpdated: {
        addListener: (fn) => listeners.onUpdated.push(fn),
        removeListener: (fn) => {
          const i = listeners.onUpdated.indexOf(fn);
          if (i >= 0) listeners.onUpdated.splice(i, 1);
        }
      },
      onRemoved: {
        addListener: (fn) => listeners.onRemoved.push(fn),
        removeListener: (fn) => {
          const i = listeners.onRemoved.indexOf(fn);
          if (i >= 0) listeners.onRemoved.splice(i, 1);
        }
      },
      async get(id) {
        if (!tabs.has(id)) throw new Error("No tab");
        return { ...tabs.get(id) };
      },
      async query(q) {
        return Array.from(tabs.values()).filter((t) => (!q.url || t.url === q.url));
      },
      async create(opts) {
        tabCreateCalls.push({ ...opts });
        const id = nextTabId++;
        const tab = {
          id,
          url: opts.url,
          active: Boolean(opts.active),
          windowId: opts.windowId || 1,
          autoDiscardable: true,
          status: "loading"
        };
        tabs.set(id, tab);
        setTimeout(() => {
          if (tabs.has(id)) {
            tabs.get(id).status = "complete";
            for (const fn of [...listeners.onUpdated]) fn(id, { status: "complete" });
          }
        }, 10);
        return { ...tab };
      },
      async update(id, props) {
        tabUpdateCalls.push({ id, ...props });
        if (!tabs.has(id)) throw new Error("No tab");
        const tab = tabs.get(id);
        Object.assign(tab, props);
        if (props.url) {
          tab.status = "loading";
          setTimeout(() => {
            if (tabs.has(id)) {
              tabs.get(id).status = "complete";
              for (const fn of [...listeners.onUpdated]) fn(id, { status: "complete" });
            }
          }, 10);
        }
        return { ...tab };
      },
      async remove(id) {
        tabRemoveCalls.push(id);
        tabs.delete(id);
        for (const fn of [...listeners.onRemoved]) fn(id);
      }
    },
    scripting: {
      async executeScript(spec) {
        if (spec.files) return [{ result: true }];
        return await scriptHandler(spec);
      }
    }
  };

  // Seed a runner tab (id 10) AND a user's active tab (id 20, e.g. YouTube/Sheets)
  tabs.set(10, { id: 10, url: "chrome-extension://mockid/runner.html", active: false, windowId: 1, autoDiscardable: true });
  tabs.set(20, { id: 20, url: "https://docs.google.com/spreadsheets/d/abc", active: true, windowId: 1, autoDiscardable: true });

  const bgCode = fs.readFileSync(path.join(ROOT, "background.js"), "utf8");
  const sandbox = {
    chrome: chromeMock,
    URL,
    setTimeout,
    clearTimeout,
    Promise,
    console
  };
  vm.createContext(sandbox);
  vm.runInContext(bgCode, sandbox);

  function sendMessage(msg, sender = { tab: { id: 10, windowId: 1 } }) {
    return new Promise((resolve) => {
      for (const fn of listeners.onMessage) {
        fn(msg, sender, resolve);
      }
    });
  }

  function connectKeepalive(tabId = 10) {
    const portMsgListeners = [];
    const portDiscListeners = [];
    const posted = [];
    const port = {
      name: "gmaps_runner_keepalive",
      sender: { tab: { id: tabId, windowId: 1 } },
      onMessage: { addListener: (fn) => portMsgListeners.push(fn) },
      onDisconnect: { addListener: (fn) => portDiscListeners.push(fn) },
      postMessage: (m) => posted.push(m),
      _emitMsg: (m) => portMsgListeners.forEach((fn) => fn(m)),
      _disconnect: () => portDiscListeners.forEach((fn) => fn()),
      _posted: posted
    };
    listeners.onConnect.forEach((fn) => fn(port));
    return port;
  }

  return {
    tabs,
    tabCreateCalls,
    tabUpdateCalls,
    tabRemoveCalls,
    sessionStore,
    sendMessage,
    connectKeepalive,
    setScriptHandler: (fn) => {
      scriptHandler = fn;
    }
  };
}

test("Background Execution: Zero focus-stealing, autoDiscardable=false, keepalive & fallback recovery", async () => {
  const env = createMockBackgroundEnv();

  // 1. Runner starts keepalive while user is on Google Sheets (tab 20)
  const port = env.connectKeepalive(10);
  port._emitMsg({ type: "PING" });
  assert.equal(port._posted.length, 1);
  assert.equal(port._posted[0].type, "PONG");
  // Runner tab protected from Opera GX / Chrome Tab Snoozer
  assert.equal(env.tabs.get(10).autoDiscardable, false);

  // 2. Discover places in Background-Safe Mode
  env.setScriptHandler(async () => [
    {
      result: {
        ok: true,
        places: [
          { key: "p1", name: "GTA Dashcam", placeUrl: "https://www.google.com/maps/place/GTA+Dashcam/" },
          { key: "p2", name: "Mississauga Auto", placeUrl: "https://www.google.com/maps/place/Mississauga+Auto/" }
        ]
      }
    }
  ]);

  const disc = await env.sendMessage({
    type: "GMAPS_DISCOVER_PLACES",
    searchUrl: "https://www.google.com/maps/search/dashcam+installation+in+Toronto,+GTA/",
    backgroundSafe: true,
    focusMaps: false,
    maxResults: 20
  });
  assert.equal(disc.ok, true);
  assert.equal(disc.places.length, 2);

  // Assert ZERO tabs were created with active: true and ZERO updates stole focus!
  assert.equal(env.tabCreateCalls.some((c) => c.active === true), false);
  assert.equal(env.tabUpdateCalls.some((c) => c.active === true), false);
  // Assert Maps worker tab has autoDiscardable: false and is saved in session storage
  const mapsTabId = env.sessionStore.gmaps_worker_tabs_v1.mapsTabId;
  assert.ok(mapsTabId);
  assert.equal(env.tabs.get(mapsTabId).autoDiscardable, false);

  // 3. Simulate click-in-feed failing (stale panel) -> must fall back to dedicated background tab without touching feed tab
  let extractCalls = 0;
  env.setScriptHandler(async () => {
    extractCalls++;
    if (extractCalls === 1) {
      return [{ result: { ok: false, needNavigate: true, error: "Stale panel" } }];
    }
    return [
      {
        result: {
          ok: true,
          name: "Mississauga Auto",
          address: "4500 Dixie Rd, Mississauga, ON L4W 1V7",
          phone: "+1 905-555-2345",
          website: "https://mississaugaauto.ca"
        }
      }
    ];
  });

  const extracted = await env.sendMessage({
    type: "GMAPS_EXTRACT_PLACE",
    place: { key: "p2", name: "Mississauga Auto", placeUrl: "https://www.google.com/maps/place/Mississauga+Auto/" }
  });
  assert.equal(extracted.ok, true);
  assert.equal(extracted.method, "direct-url");
  assert.equal(extracted.name, "Mississauga Auto");
  // Still ZERO focus stealing!
  assert.equal(env.tabCreateCalls.some((c) => c.active === true), false);
  assert.equal(env.tabUpdateCalls.some((c) => c.active === true), false);

  // 4. Simulate a broken/error website (chrome-error://) -> gracefully fails without crashing worker
  const webFail = await env.sendMessage({
    type: "GMAPS_SCAN_WEBSITE",
    url: "chrome-error://chromewebdata/"
  });
  assert.equal(webFail.scanned, false);

  // 5. Unthrottled background sleep works quickly
  const t0 = Date.now();
  const sleepRes = await env.sendMessage({ type: "GMAPS_SLEEP", ms: 40 });
  assert.equal(sleepRes.ok, true);
  assert.ok(Date.now() - t0 >= 30);

  // 6. Simulate user closing runner tab mid-run -> all worker tabs cleaned up automatically (zero zombie tabs!)
  port._disconnect();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(env.tabs.has(mapsTabId), false, "Maps worker tab must be cleaned up on runner close");
  assert.equal(env.tabs.has(20), true, "User's own Google Sheets tab must stay untouched!");
});
