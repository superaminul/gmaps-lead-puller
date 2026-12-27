// Injected into Google Maps tabs to:
// 1. Scroll the search results feed and collect unique /maps/place/ URLs
// 2. Click a place card right inside the live Maps feed WITH strict stale-panel protection
//    (never returns the previous shop's details!)
// 3. Fallback extraction on a direct /maps/place/ detail page.

(function () {
  if (window.__GMapsExtractorLoaded) return;
  window.__GMapsExtractorLoaded = true;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function cleanText(str) {
    return String(str || "")
      .replace(/[\uE000-\uF8FF]/g, "")
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function normName(str) {
    return cleanText(str).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function namesRoughlyMatch(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) return true;
    const tokensA = a.split(" ").filter(Boolean);
    const tokensB = new Set(b.split(" ").filter(Boolean));
    if (tokensA.length === 0 || tokensB.size === 0) return false;
    let common = 0;
    for (const t of tokensA) {
      if (tokensB.has(t)) common++;
    }
    return common / Math.max(tokensA.length, tokensB.size) >= 0.75;
  }

  function getBodyTextSample(limit = 2000) {
    if (!document.body) return "";
    return String(document.body.innerText || document.body.textContent || "").slice(0, limit);
  }

  function isConsentPage() {
    const host = (window.location && window.location.hostname) || "";
    if (host.includes("consent.google.")) return true;
    if (document.querySelector('form[action*="consent.google."]')) return true;
    if (!document.querySelector('[role="feed"]') && !document.querySelector("h1.DUwDvf")) {
      const sample = getBodyTextSample(1800);
      if (/before you continue to google/i.test(sample)) return true;
    }
    return false;
  }

  function isCaptchaOrBlockedPage() {
    const href = (window.location && window.location.href) || "";
    if (/\/sorry(?:\/|$|\?)/i.test(href)) return true;
    if (document.querySelector('#captcha-form, form[action*="/sorry/"]')) return true;
    const text = getBodyTextSample(2000);
    if (
      /unusual traffic from your computer network|detected unusual traffic|sending automated queries|to continue, please type the characters below/i.test(
        text
      )
    ) {
      return true;
    }
    if (
      !document.querySelector('[role="feed"]') &&
      !document.querySelector("h1.DUwDvf") &&
      document.querySelector('iframe[src*="recaptcha"], .g-recaptcha')
    ) {
      return true;
    }
    return false;
  }

  function canonicalPlaceKey(rawUrl) {
    try {
      const u = new URL(rawUrl, window.location.origin);
      const dataIdMatch = rawUrl.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
      if (dataIdMatch) return dataIdMatch[1].toLowerCase();
      const match = u.pathname.match(/^(\/maps\/place\/[^/]+)/);
      if (match) return decodeURIComponent(match[1]).toLowerCase();
      return u.pathname.toLowerCase();
    } catch {
      return String(rawUrl || "").toLowerCase();
    }
  }

  function isCardSponsored(anchorEl) {
    try {
      const card = anchorEl.closest(".Nv2PK, [role='article']");
      if (!card || card.getAttribute("role") === "feed") return false;
      const badges = card.querySelectorAll("span, div, h1");
      for (const el of badges) {
        if (el.children.length === 0 && /^sponsored$/i.test(cleanText(el.textContent))) {
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  function getBrandKey(name) {
    if (window.GMapsLeadUtils && typeof window.GMapsLeadUtils.normalizeBrandKey === "function") {
      return window.GMapsLeadUtils.normalizeBrandKey(name);
    }
    return normName(name);
  }

  function collectVisiblePlaceLinks(allSeenMap, newPlacesMap, skipSponsored, knownKeySet, knownNameSet, knownBrandSet) {
    const anchors = document.querySelectorAll('a.hfpxzc[href*="/maps/place/"], a[href*="/maps/place/"]');
    let addedAll = 0;
    let addedNew = 0;

    for (const a of anchors) {
      const href = a.href || "";
      if (!href || !href.includes("/maps/place/")) continue;
      if (skipSponsored && isCardSponsored(a)) continue;

      const key = canonicalPlaceKey(href);
      if (!key || allSeenMap.has(key)) continue;

      let name = cleanText((a.getAttribute("aria-label") || "").replace(/\s*[·•]\s*Visited link$/i, ""));
      if (!name) {
        const card = a.closest('.Nv2PK, [role="article"]') || a.parentElement;
        const titleEl = card ? card.querySelector(".qBF1Pd, .fontHeadlineSmall") : null;
        name = cleanText((titleEl && titleEl.textContent) || a.textContent || "");
      }

      const entry = {
        key,
        name: name || "Unnamed Place",
        placeUrl: href
      };
      allSeenMap.set(key, entry);
      addedAll++;

      const nName = normName(entry.name);
      const bKey = getBrandKey(entry.name);
      const isAlreadyKnown =
        (knownKeySet && knownKeySet.has(key)) ||
        (knownNameSet && nName && knownNameSet.has(nName)) ||
        (knownBrandSet && bKey && knownBrandSet.has(bKey));

      if (!isAlreadyKnown) {
        newPlacesMap.set(key, entry);
        addedNew++;
      }
    }
    return { addedAll, addedNew };
  }

  function nudgeFeedScroll(feedEl) {
    if (!feedEl || !feedEl.isConnected) return;
    try {
      feedEl.scrollTop = feedEl.scrollHeight;
      feedEl.dispatchEvent(new Event("scroll", { bubbles: true }));
      feedEl.dispatchEvent(new WheelEvent("wheel", { deltaY: 1200, bubbles: true, cancelable: true }));
      const anchors = feedEl.querySelectorAll('a.hfpxzc[href*="/maps/place/"], a[href*="/maps/place/"]');
      if (anchors.length > 0) {
        anchors[anchors.length - 1].scrollIntoView({ behavior: "instant", block: "end" });
      }
    } catch (_) {
      try {
        feedEl.scrollTop = feedEl.scrollHeight;
      } catch (_) {}
    }
  }

  function hasReachedEndOfFeed(feedEl) {
    if (!feedEl) return false;
    const text = feedEl.innerText || feedEl.textContent || "";
    return /reached the end of the list/i.test(text);
  }

  function findDetailHeadingAndRoot() {
    const ignored = new Set(["results", "google maps", "sponsored", ""]);
    const candidates = [
      ...document.querySelectorAll("h1.DUwDvf"),
      ...document.querySelectorAll('[role="main"] h1.fontHeadlineLarge'),
      ...document.querySelectorAll('[role="main"] h1')
    ];

    let fallback = null;
    for (const h1 of candidates) {
      const txt = cleanText(h1.textContent);
      if (!txt || ignored.has(txt.toLowerCase())) continue;
      const root = h1.closest('[role="main"]') || document.body;
      const hidden = Boolean(h1.closest && h1.closest('[aria-hidden="true"]'));
      if (!hidden) return { name: txt, root };
      if (!fallback) fallback = { name: txt, root };
    }
    return fallback || { name: "", root: null };
  }

  function readButtonValue(el, prefixRegex) {
    if (!el) return "";
    const textNode = el.querySelector(".Io6YTe, .rogA2c, .fontBodyMedium");
    const directText = cleanText(textNode && textNode.textContent);
    if (directText) return directText;
    const aria = cleanText(el.getAttribute("aria-label") || "");
    if (aria) return cleanText(aria.replace(prefixRegex, ""));
    return cleanText(el.textContent || "");
  }

  function getDetailAddressQuick(scope) {
    if (!scope) return "";
    const btn =
      scope.querySelector('button[data-item-id="address"]') ||
      scope.querySelector('button[aria-label^="Address:"]');
    return btn ? readButtonValue(btn, /^Address:\s*/i) : "";
  }

  function getDetailPhoneQuick(scope) {
    if (!scope) return "";
    const btn =
      scope.querySelector('button[data-item-id^="phone:tel:"]') ||
      scope.querySelector('button[data-item-id^="phone:"]') ||
      scope.querySelector('button[aria-label^="Phone:"]');
    if (btn) {
      const val = readButtonValue(btn, /^Phone:\s*/i);
      if (val) return val;
      const itemId = btn.getAttribute("data-item-id") || "";
      if (itemId.startsWith("phone:tel:")) {
        return itemId.slice("phone:tel:".length);
      }
    }
    const tel = scope.querySelector('a[href^="tel:"]');
    return tel ? cleanText((tel.getAttribute("href") || "").replace(/^tel:/i, "")) : "";
  }

  function queryFallbackOutsideHidden(scope, selector) {
    const el = document.querySelector(selector);
    if (!el) return null;
    if (el.closest && el.closest('[aria-hidden="true"]')) return null;
    const elMain = el.closest ? el.closest('[role="main"]') : null;
    if (scope && scope !== document.body && elMain && elMain !== scope) return null;
    return el;
  }

  function parseDetailsFromRoot(root, fallbackName) {
    const scope = root || document.body;
    const { name: detectedName } = findDetailHeadingAndRoot();
    const name = detectedName || fallbackName || "";

    // 1. Address (detail panel first, then safe document fallback + service area for mobile installers)
    let address = "";
    const addrBtn =
      scope.querySelector('button[data-item-id="address"]') ||
      scope.querySelector('button[aria-label^="Address:"]') ||
      scope.querySelector('[data-tooltip="Copy address"]') ||
      queryFallbackOutsideHidden(scope, 'button[data-item-id="address"]') ||
      queryFallbackOutsideHidden(scope, 'button[aria-label^="Address:"]');
    if (addrBtn) {
      address = readButtonValue(addrBtn, /^Address:\s*/i);
    }
    if (!address) {
      const areaBtn =
        scope.querySelector('button[data-item-id="locatedin"]') ||
        scope.querySelector('button[data-item-id="serviceArea"]') ||
        scope.querySelector('button[aria-label^="Areas served:"]') ||
        scope.querySelector('button[data-item-id="oloc"]') ||
        scope.querySelector('button[aria-label^="Plus code:"]');
      if (areaBtn) {
        address = readButtonValue(areaBtn, /^(?:Located in|Areas served|Plus code|Location):\s*/i);
      }
    }
    if (!address) {
      const infoLines = scope.querySelectorAll(".Io6YTe");
      for (const el of infoLines) {
        const t = cleanText(el.textContent);
        if (/^Serves\s+.+/i.test(t) || /\b[ABCEGHJ-NPRSTVXY]\d[A-Z]\s*\d[A-Z]\d\b/i.test(t)) {
          address = t;
          break;
        }
      }
    }

    // 2. Phone
    let phone = "";
    const phoneBtn =
      scope.querySelector('button[data-item-id^="phone:tel:"]') ||
      scope.querySelector('button[data-item-id^="phone:"]') ||
      scope.querySelector('button[aria-label^="Phone:"]') ||
      queryFallbackOutsideHidden(scope, 'button[data-item-id^="phone:tel:"]');
    if (phoneBtn) {
      phone = readButtonValue(phoneBtn, /^Phone:\s*/i);
      if (!phone) {
        const itemId = phoneBtn.getAttribute("data-item-id") || "";
        if (itemId.startsWith("phone:tel:")) {
          phone = itemId.slice("phone:tel:".length);
        }
      }
    }
    if (!phone) {
      const telAnchor = scope.querySelector('a[href^="tel:"]');
      if (telAnchor) {
        phone = (telAnchor.getAttribute("href") || "").replace(/^tel:/i, "");
      }
    }
    if (!phone) {
      const infoLines = scope.querySelectorAll(".Io6YTe");
      for (const el of infoLines) {
        const t = cleanText(el.textContent);
        if (/^(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}$/.test(t)) {
          phone = t;
          break;
        }
      }
    }

    // 3. Website
    let website = "";
    const webAnchor =
      scope.querySelector('a[data-item-id="authority"]') ||
      scope.querySelector('a[aria-label^="Website:"]') ||
      scope.querySelector('a[data-tooltip="Open website"]');
    if (webAnchor && webAnchor.href) {
      website = webAnchor.href.trim();
    } else {
      const webBtn = scope.querySelector('button[data-item-id="authority"]');
      if (webBtn) {
        const rawWeb = readButtonValue(webBtn, /^Website:\s*/i);
        if (rawWeb && rawWeb.includes(".")) {
          website = /^https?:\/\//i.test(rawWeb) ? rawWeb : `https://${rawWeb}`;
        }
      }
    }

    // 4. Facebook link directly visible on Google Maps panel
    let facebook = "";
    const fbAnchors = scope.querySelectorAll('a[href*="facebook.com"], a[href*="fb.com"], a[href*="fb.me"]');
    for (const a of fbAnchors) {
      const h = a.href || "";
      if (h && !/sharer|share\.php|plugins|dialog/i.test(h)) {
        facebook = h;
        break;
      }
    }

    // 5. Category
    const catEl = scope.querySelector("button.DkEaL");
    const category = cleanText(catEl && catEl.textContent);

    return {
      ok: true,
      name,
      address,
      phone,
      website,
      facebook,
      category,
      placeUrl: window.location.href
    };
  }

  function hasInfoButtons(scope) {
    if (!scope) return false;
    return Boolean(
      scope.querySelector('button[data-item-id="address"]') ||
      scope.querySelector('button[data-item-id^="phone:"]') ||
      scope.querySelector('a[data-item-id="authority"]') ||
      scope.querySelector('button[aria-label^="Address:"]') ||
      scope.querySelector('button[aria-label^="Phone:"]') ||
      scope.querySelector('button[data-item-id="serviceArea"]') ||
      scope.querySelector(".Io6YTe")
    );
  }

  window.GMapsExtractor = {
    collectSearchPlaces: async function (options) {
      const opts = options || {};
      const maxResults = Math.max(1, parseInt(opts.maxResults, 10) || 60);
      const scrollPauseMs = Math.max(600, parseInt(opts.scrollPauseMs, 10) || 1200);
      const skipSponsored = Boolean(opts.skipSponsored);
      const knownKeySet = new Set(
        Array.isArray(opts.knownKeys) ? opts.knownKeys.map((k) => String(k || "").toLowerCase()).filter(Boolean) : []
      );
      const knownNameSet = new Set(
        Array.isArray(opts.knownNames) ? opts.knownNames.map((n) => normName(n)).filter(Boolean) : []
      );
      const knownBrandSet = new Set(
        Array.isArray(opts.knownBrands) ? opts.knownBrands.map((b) => String(b || "").trim().toLowerCase()).filter(Boolean) : []
      );
      window.__gmapsStopRequested = false;

      if (isConsentPage()) {
        return {
          ok: false,
          blocked: true,
          error: "Google consent page appeared. Accept cookies in Google Maps once, then retry.",
          places: []
        };
      }
      if (isCaptchaOrBlockedPage()) {
        return {
          ok: false,
          blocked: true,
          error: "Google showed a verification / unusual traffic check. Solve it in Google Maps first, then resume.",
          places: []
        };
      }

      const waitDeadline = Date.now() + 18000;
      let feedEl = null;
      let isSinglePlace = false;

      while (Date.now() < waitDeadline) {
        if (window.__gmapsStopRequested) break;
        if (isConsentPage()) {
          return {
            ok: false,
            blocked: true,
            error: "Google consent page appeared. Accept cookies in Google Maps once, then retry.",
            places: []
          };
        }
        if (isCaptchaOrBlockedPage()) {
          return {
            ok: false,
            blocked: true,
            error: "Google showed a verification / unusual traffic check. Solve it in Google Maps first, then resume.",
            places: []
          };
        }
        feedEl = document.querySelector('[role="feed"]');
        if (feedEl && feedEl.querySelector('a[href*="/maps/place/"]')) {
          break;
        }
        if (document.querySelectorAll('a.hfpxzc[href*="/maps/place/"]').length >= 2) {
          feedEl = document.querySelector('[role="feed"]');
          break;
        }
        const detail = findDetailHeadingAndRoot();
        if (detail.name && window.location.href.includes("/maps/place/") && !document.querySelector('[role="feed"]')) {
          isSinglePlace = true;
          break;
        }
        const bodyText = getBodyTextSample(3000);
        if (/Google Maps can't find|No results found/i.test(bodyText)) {
          return { ok: true, singlePlace: false, places: [], note: "No results found on Google Maps." };
        }
        await sleep(300);
      }

      if (isSinglePlace) {
        const detail = findDetailHeadingAndRoot();
        const key = canonicalPlaceKey(window.location.href);
        const name = detail.name || "Place";
        const bKey = getBrandKey(name);
        const alreadyKnown =
          knownKeySet.has(key) ||
          knownNameSet.has(normName(name)) ||
          (bKey && knownBrandSet.has(bKey));
        return {
          ok: true,
          singlePlace: true,
          places: alreadyKnown ? [] : [{ key, name, placeUrl: window.location.href }],
          totalScannedInFeed: 1,
          skippedKnownCount: alreadyKnown ? 1 : 0,
          reachedEnd: true
        };
      }

      const allSeenMap = new Map();
      const newPlacesMap = new Map();
      collectVisiblePlaceLinks(allSeenMap, newPlacesMap, skipSponsored, knownKeySet, knownNameSet, knownBrandSet);

      if (!feedEl) {
        return {
          ok: allSeenMap.size > 0,
          singlePlace: false,
          places: Array.from(newPlacesMap.values()).slice(0, maxResults),
          totalScannedInFeed: allSeenMap.size,
          skippedKnownCount: Math.max(0, allSeenMap.size - newPlacesMap.size),
          error: allSeenMap.size === 0 ? "Could not detect Google Maps results list." : undefined
        };
      }

      let stagnantRounds = 0;
      let lastHeight = feedEl.scrollHeight;
      let lastAllCount = allSeenMap.size;
      // Allow enough scroll rounds to skip past already-collected shops AND gather maxResults NEW ones!
      const maxScrollIterations = Math.min(180, Math.ceil((maxResults + knownKeySet.size) / 3) + 25);
      const scrollDeadline = Date.now() + Math.max(90000, maxScrollIterations * (scrollPauseMs + 1500));

      for (let round = 0; round < maxScrollIterations; round++) {
        if (window.__gmapsStopRequested) break;
        if (Date.now() > scrollDeadline) break;
        if (isConsentPage()) {
          return {
            ok: false,
            blocked: true,
            error: "Google consent page appeared during scroll.",
            places: Array.from(newPlacesMap.values()).slice(0, maxResults)
          };
        }
        if (isCaptchaOrBlockedPage()) {
          return {
            ok: false,
            blocked: true,
            error: "Google verification check appeared during scroll.",
            places: Array.from(newPlacesMap.values()).slice(0, maxResults)
          };
        }
        if (!feedEl || !feedEl.isConnected) {
          feedEl = document.querySelector('[role="feed"]');
          if (!feedEl) break;
        }
        if (newPlacesMap.size >= maxResults) break;
        if (hasReachedEndOfFeed(feedEl)) break;

        nudgeFeedScroll(feedEl);
        await sleep(scrollPauseMs);

        collectVisiblePlaceLinks(allSeenMap, newPlacesMap, skipSponsored, knownKeySet, knownNameSet, knownBrandSet);

        const newHeight = feedEl.scrollHeight;
        const newAllCount = allSeenMap.size;

        if (newAllCount === lastAllCount && newHeight === lastHeight) {
          stagnantRounds++;
          // Gentle bounce scroll to trigger Google Maps lazy IntersectionObserver
          try {
            feedEl.scrollTop = Math.max(0, feedEl.scrollHeight - 500);
          } catch (_) {}
          await sleep(280);
          nudgeFeedScroll(feedEl);
          await sleep(650);
          collectVisiblePlaceLinks(allSeenMap, newPlacesMap, skipSponsored, knownKeySet, knownNameSet, knownBrandSet);

          if (allSeenMap.size === lastAllCount && feedEl.scrollHeight === lastHeight) {
            if (stagnantRounds >= 6) {
              break;
            }
          } else {
            stagnantRounds = 0;
            lastHeight = feedEl.scrollHeight;
            lastAllCount = allSeenMap.size;
          }
        } else {
          stagnantRounds = 0;
          lastHeight = newHeight;
          lastAllCount = newAllCount;
        }
      }

      return {
        ok: true,
        singlePlace: false,
        places: Array.from(newPlacesMap.values()).slice(0, maxResults),
        totalScannedInFeed: allSeenMap.size,
        skippedKnownCount: Math.max(0, allSeenMap.size - newPlacesMap.size),
        reachedEnd: hasReachedEndOfFeed(feedEl),
        wasHiddenTab: Boolean(document.hidden)
      };
    },

    // Fast in-place extraction with STRICT stale-panel protection:
    // NEVER returns the previous shop's data if the detail panel did not actually switch!
    clickPlaceInFeedAndExtract: async function (place) {
      if (isConsentPage()) {
        return { ok: false, blocked: true, needNavigate: false, error: "Google consent page active." };
      }
      if (isCaptchaOrBlockedPage()) {
        return { ok: false, blocked: true, needNavigate: false, error: "Google verification check appeared." };
      }

      const targetKey = (place && place.key) || canonicalPlaceKey(place && place.placeUrl);
      const targetNorm = normName((place && place.name) || "");

      const anchors = document.querySelectorAll('a.hfpxzc[href*="/maps/place/"], a[href*="/maps/place/"]');
      if (anchors.length === 0) {
        return { ok: false, needNavigate: true, error: "Feed not present on tab." };
      }

      let matchAnchor = null;
      for (const a of anchors) {
        if (canonicalPlaceKey(a.href) === targetKey) {
          matchAnchor = a;
          break;
        }
      }
      if (!matchAnchor && targetNorm) {
        for (const a of anchors) {
          const ariaLabel = (a.getAttribute("aria-label") || "").replace(/\s*[·•]\s*Visited link$/i, "");
          if (normName(ariaLabel) === targetNorm) {
            matchAnchor = a;
            break;
          }
        }
      }

      if (!matchAnchor) {
        return { ok: false, needNavigate: true, error: "Card not in feed DOM." };
      }

      // Capture current state BEFORE clicking so we can prove the panel truly switched!
      const prevDetail = findDetailHeadingAndRoot();
      const prevNorm = normName(prevDetail.name);
      const prevAddr = getDetailAddressQuick(prevDetail.root);
      const prevPhone = getDetailPhoneQuick(prevDetail.root);
      const prevUrl = window.location.href;
      const prevKey = canonicalPlaceKey(prevUrl);
      const sameNameAsPrev = Boolean(prevNorm && targetNorm && namesRoughlyMatch(targetNorm, prevNorm));

      // If this exact card is NOT already open, click it
      const alreadyShowingThisExactPlace =
        Boolean(prevNorm && targetKey && prevKey === targetKey) &&
        (!targetNorm || sameNameAsPrev) &&
        hasInfoButtons(prevDetail.root);

      if (!alreadyShowingThisExactPlace) {
        try {
          matchAnchor.scrollIntoView({ behavior: "instant", block: "center" });
        } catch (_) {
          matchAnchor.scrollIntoView();
        }
        await sleep(100);
        matchAnchor.click();

        const deadline = Date.now() + 4500;
        let switched = false;

        while (Date.now() < deadline) {
          if (window.__gmapsStopRequested) {
            return { ok: false, needNavigate: false, error: "Stop requested." };
          }
          if (isConsentPage()) {
            return { ok: false, blocked: true, needNavigate: false, error: "Google consent page active." };
          }
          if (isCaptchaOrBlockedPage()) {
            return { ok: false, blocked: true, needNavigate: false, error: "Google verification check appeared." };
          }

          const cur = findDetailHeadingAndRoot();
          const curNorm = normName(cur.name);
          const curAddr = getDetailAddressQuick(cur.root);
          const curPhone = getDetailPhoneQuick(cur.root);
          const curUrl = window.location.href;
          const curKey = canonicalPlaceKey(curUrl);

          const urlSwitchedToTarget =
            Boolean(targetKey) && curUrl !== prevUrl && curKey === targetKey;
          const headingChanged =
            Boolean(curNorm) && (!prevNorm || curNorm !== prevNorm);
          const addressChanged =
            Boolean(curAddr) && (!prevAddr || curAddr !== prevAddr);
          const phoneChanged =
            Boolean(curPhone) && (!prevPhone || curPhone !== prevPhone);

          // Never treat URL change alone as switched while the DOM still displays the previous shop!
          const domStillShowsPreviousShop =
            Boolean(prevNorm) &&
            curNorm === prevNorm &&
            (!sameNameAsPrev ||
              (Boolean(prevAddr) && curAddr === prevAddr && (!prevPhone || curPhone === prevPhone)));

          if (
            !domStillShowsPreviousShop &&
            (urlSwitchedToTarget || headingChanged || addressChanged || phoneChanged) &&
            hasInfoButtons(cur.root)
          ) {
            await sleep(320);
            switched = true;
            break;
          }
          await sleep(160);
        }

        if (!switched) {
          // CRITICAL: Never return stale previous shop! Tell background.js to navigate cleanly.
          return {
            ok: false,
            needNavigate: true,
            error: "Detail panel did not switch after click; falling back to direct URL."
          };
        }
      }

      if (isConsentPage()) {
        return { ok: false, blocked: true, needNavigate: false, error: "Google consent page active." };
      }
      if (isCaptchaOrBlockedPage()) {
        return { ok: false, blocked: true, needNavigate: false, error: "Google verification check appeared." };
      }

      const finalDetail = findDetailHeadingAndRoot();
      if (!finalDetail.name || !finalDetail.root) {
        return { ok: false, needNavigate: true, error: "Detail pane empty after switch." };
      }

      // Ironclad post-switch stale-panel guards (covers different shops, missing addresses, & same-name chain branches!)
      const finalNorm = normName(finalDetail.name);
      const finalAddr = getDetailAddressQuick(finalDetail.root);
      const finalPhone = getDetailPhoneQuick(finalDetail.root);
      const finalKey = canonicalPlaceKey(window.location.href);

      if (!alreadyShowingThisExactPlace) {
        if (prevNorm && finalNorm === prevNorm && !sameNameAsPrev) {
          return {
            ok: false,
            needNavigate: true,
            error: "Detected stale panel heading; falling back to direct URL."
          };
        }
        if (
          prevNorm &&
          finalNorm === prevNorm &&
          sameNameAsPrev &&
          prevAddr &&
          finalAddr === prevAddr &&
          (!prevPhone || finalPhone === prevPhone)
        ) {
          return {
            ok: false,
            needNavigate: true,
            error: "Detected stale chain branch panel; falling back to direct URL."
          };
        }
        if (
          targetNorm &&
          finalNorm &&
          !namesRoughlyMatch(finalNorm, targetNorm) &&
          (!targetKey || finalKey !== targetKey)
        ) {
          return {
            ok: false,
            needNavigate: true,
            error: "Detail panel mismatch with target place; falling back to direct URL."
          };
        }
      }

      let parsed = parseDetailsFromRoot(finalDetail.root, place && place.name);
      if (!parsed.address && !parsed.phone && !parsed.website) {
        await sleep(300);
        const retryDetail = findDetailHeadingAndRoot();
        parsed = parseDetailsFromRoot(retryDetail.root || finalDetail.root, place && place.name);
      }
      parsed.placeUrl = (place && place.placeUrl) || parsed.placeUrl;
      return parsed;
    },

    // Direct /maps/place/ extraction (used as reliable fallback)
    extractPlaceDetails: async function (fallbackName) {
      if (isConsentPage()) {
        return { ok: false, blocked: true, error: "Google consent page blocked place load." };
      }
      if (isCaptchaOrBlockedPage()) {
        return { ok: false, blocked: true, error: "Google verification check blocked place load." };
      }

      const deadline = Date.now() + 11000;
      let detail = { name: "", root: null };

      while (Date.now() < deadline) {
        if (window.__gmapsStopRequested) {
          return { ok: false, error: "Stop requested." };
        }
        if (isConsentPage()) {
          return { ok: false, blocked: true, error: "Google consent page blocked place load." };
        }
        if (isCaptchaOrBlockedPage()) {
          return { ok: false, blocked: true, error: "Google verification check blocked place load." };
        }
        detail = findDetailHeadingAndRoot();
        if (detail.name && hasInfoButtons(detail.root)) {
          await sleep(380);
          break;
        }
        await sleep(200);
      }

      if (isConsentPage()) {
        return { ok: false, blocked: true, error: "Google consent page blocked place load." };
      }
      if (isCaptchaOrBlockedPage()) {
        return { ok: false, blocked: true, error: "Google verification check blocked place load." };
      }

      detail = findDetailHeadingAndRoot();
      const parsed = parseDetailsFromRoot(detail.root, fallbackName);
      if (!detail.name && !parsed.address && !parsed.phone && !parsed.website) {
        return { ok: false, error: "Place details did not load on Google Maps." };
      }
      return parsed;
    }
  };
})();
