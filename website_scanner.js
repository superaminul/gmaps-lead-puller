// Injected into a business's website tab to harvest Phone, Email, Facebook links,
// JSON-LD structured contact data, and a candidate Contact/About subpage URL.

(function () {
  if (window.__GMapsWebsiteScannerLoaded) return;
  window.__GMapsWebsiteScannerLoaded = true;

  function getAnchorHrefString(a) {
    if (!a) return "";
    if (typeof a.href === "string") return a.href;
    if (a.href && typeof a.href.baseVal === "string") return a.href.baseVal;
    return a.getAttribute("href") || "";
  }

  function collectJsonLd() {
    const phones = [];
    const emails = [];
    const sameAs = [];

    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const s of scripts) {
      try {
        const parsed = JSON.parse(s.textContent || "");
        walk(parsed, 0);
      } catch (_) {
        // Ignore malformed JSON-LD
      }
    }

    function walk(node, depth) {
      if (!node || typeof node !== "object" || depth > 25) return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item, depth + 1);
        return;
      }
      if (typeof node.telephone === "string" || typeof node.telephone === "number") {
        phones.push(String(node.telephone));
      } else if (Array.isArray(node.telephone)) {
        for (const t of node.telephone) {
          if (typeof t === "string" || typeof t === "number") phones.push(String(t));
        }
      }
      if (typeof node.email === "string") {
        emails.push(node.email);
      } else if (Array.isArray(node.email)) {
        for (const e of node.email) if (typeof e === "string") emails.push(e);
      }
      if (typeof node.sameAs === "string") {
        sameAs.push(node.sameAs);
      } else if (Array.isArray(node.sameAs)) {
        for (const link of node.sameAs) if (typeof link === "string") sameAs.push(link);
      }
      for (const val of Object.values(node)) {
        if (val && typeof val === "object") walk(val, depth + 1);
      }
    }

    return { phones, emails, sameAs };
  }

  function findBestContactSubpage() {
    const origin = window.location.origin;
    const currentPath = window.location.pathname.replace(/\/+$/, "").toLowerCase();
    const candidates = [];
    const badPathRe =
      /(^|\/)(privacy|terms|policy|cookie|legal|login|signin|sign-in|signup|sign-up|register|cart|checkout|account|wp-login|wp-admin|blog|news|article|product|category)(\/|$)/i;

    const anchors = document.querySelectorAll("a[href]");
    for (const a of anchors) {
      const rawHref = (a.getAttribute("href") || "").trim();
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        /^mailto:/i.test(rawHref) ||
        /^tel:/i.test(rawHref) ||
        /^javascript:/i.test(rawHref)
      ) {
        continue;
      }
      let parsed;
      try {
        parsed = new URL(getAnchorHrefString(a), origin);
      } catch {
        continue;
      }
      if (parsed.origin !== origin) continue;
      const path = parsed.pathname.replace(/\/+$/, "").toLowerCase();
      if (!path || path === currentPath) continue;
      if (/\.(pdf|jpg|jpeg|png|gif|webp|svg|zip|mp4|docx?|xlsx?|css|js|xml|json)$/i.test(path)) continue;
      if (badPathRe.test(path)) continue;

      parsed.hash = "";
      const label = (a.textContent || a.getAttribute("aria-label") || "").trim().toLowerCase();
      let score = 0;

      if (/(^|\/)(contact|contact-us|contactus|get-in-touch|reach-us|contactez-nous|nous-joindre)(\/|$)/i.test(path)) {
        score += 100;
      } else if (/contact/i.test(path)) {
        score += 80;
      } else if (/contact|nous joindre/i.test(label)) {
        score += 75;
      } else if (/(^|\/)(locations?|find-us|book|booking)(\/|$)/i.test(path)) {
        score += 45;
      } else if (/(^|\/)(about|about-us|a-propos)(\/|$)/i.test(path)) {
        score += 35;
      } else if (/about|à propos/i.test(label)) {
        score += 25;
      }

      if (score > 0 && parsed.search.length > 40) {
        score -= 20;
      }

      if (score > 0) {
        candidates.push({ url: parsed.toString(), score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates.length > 0 ? candidates[0].url : "";
  }

  function decodeCfEmail(hex) {
    try {
      const clean = String(hex || "").trim();
      if (!clean || clean.length < 4 || clean.length > 400 || clean.length % 2 !== 0) return "";
      if (!/^[0-9a-f]+$/i.test(clean)) return "";
      const key = parseInt(clean.slice(0, 2), 16);
      let out = "";
      for (let i = 2; i < clean.length; i += 2) {
        const charCode = parseInt(clean.slice(i, i + 2), 16) ^ key;
        out += String.fromCharCode(charCode);
      }
      return out;
    } catch {
      return "";
    }
  }

  function sliceHtmlHeadAndFooter(html) {
    if (!html) return "";
    if (html.length <= 250000) return html;
    // Keep head/main + footer so bottom-of-page contact/social links are never truncated
    return html.slice(0, 150000) + "\n" + html.slice(-100000);
  }

  window.GMapsWebsiteScanner = {
    scanPage: function () {
      const telLinks = [];
      const mailtoLinks = [];
      const fbLinks = [];

      try {
        const anchors = document.querySelectorAll("a[href]");
        for (const a of anchors) {
          const href = (a.getAttribute("href") || "").trim();
          const absHref = getAnchorHrefString(a) || href;
          if (/^tel:/i.test(href)) {
            telLinks.push(href);
          } else if (/^mailto:/i.test(href)) {
            mailtoLinks.push(href);
          } else if (/\/cdn-cgi\/l\/email-protection#([0-9a-f]+)/i.test(absHref)) {
            const m = absHref.match(/\/cdn-cgi\/l\/email-protection#([0-9a-f]+)/i);
            const decoded = m ? decodeCfEmail(m[1]) : "";
            if (decoded && decoded.includes("@")) mailtoLinks.push(decoded);
          } else if (/(?:facebook\.com|fb\.com|fb\.me)/i.test(absHref)) {
            fbLinks.push(absHref);
          }
        }
      } catch (_) {}

      // Decode Cloudflare-obfuscated emails if present on the live DOM
      try {
        const cfNodes = document.querySelectorAll("[data-cfemail]");
        for (const node of cfNodes) {
          const decoded = decodeCfEmail(node.getAttribute("data-cfemail"));
          if (decoded && decoded.includes("@")) {
            mailtoLinks.push(decoded);
          }
        }
      } catch (_) {}

      // Harvest common builder data attributes for obfuscated email/phone
      try {
        const dataEmailNodes = document.querySelectorAll("[data-email], [data-mail]");
        let count = 0;
        for (const node of dataEmailNodes) {
          if (++count > 100) break;
          const val = (node.getAttribute("data-email") || node.getAttribute("data-mail") || "").trim();
          if (val && val.includes("@")) mailtoLinks.push(val);
        }
        const dataPhoneNodes = document.querySelectorAll("[data-phone], [data-tel]");
        count = 0;
        for (const node of dataPhoneNodes) {
          if (++count > 100) break;
          const val = (node.getAttribute("data-phone") || node.getAttribute("data-tel") || "").trim();
          if (val) telLinks.push(val);
        }
      } catch (_) {}

      // Harvest embedded Facebook Page Plugin iframes, fb-page divs, and rel="me"/og:see_also links
      try {
        const fbIframes = document.querySelectorAll('iframe[src*="facebook.com/plugins/"]');
        for (const frame of fbIframes) {
          try {
            const u = new URL(frame.getAttribute("src") || "", window.location.origin);
            const target = u.searchParams.get("href");
            if (target && /(?:facebook\.com|fb\.com|fb\.me)/i.test(target)) {
              fbLinks.push(target);
            }
          } catch (_) {}
        }
        const fbWidgets = document.querySelectorAll(".fb-page[data-href], .fb-like[data-href]");
        for (const w of fbWidgets) {
          const target = (w.getAttribute("data-href") || "").trim();
          if (target && /(?:facebook\.com|fb\.com|fb\.me)/i.test(target)) {
            fbLinks.push(target);
          }
        }
        const metaSocial = document.querySelectorAll('link[rel~="me"][href], meta[property="og:see_also"][content]');
        for (const m of metaSocial) {
          const val = (m.getAttribute("href") || m.getAttribute("content") || "").trim();
          if (val && /(?:facebook\.com|fb\.com|fb\.me)/i.test(val)) {
            fbLinks.push(val);
          }
        }
      } catch (_) {}

      const jsonLd = collectJsonLd();
      for (const s of jsonLd.sameAs) {
        if (/(?:facebook\.com|fb\.com|fb\.me)/i.test(s)) {
          fbLinks.push(s);
        }
      }

      const bodyText = document.body ? (document.body.innerText || "").slice(0, 150000) : "";
      const rawHtml = document.documentElement
        ? sliceHtmlHeadAndFooter(document.documentElement.innerHTML || "")
        : "";

      let contactUrl = "";
      try {
        contactUrl = findBestContactSubpage();
      } catch (_) {}

      return {
        scanned: true,
        url: window.location.href,
        telLinks,
        mailtoLinks,
        fbLinks,
        jsonLdPhones: jsonLd.phones,
        jsonLdEmails: jsonLd.emails,
        text: bodyText,
        rawHtml,
        contactUrl
      };
    }
  };
})();
