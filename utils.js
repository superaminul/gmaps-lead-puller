(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GMapsLeadUtils = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const GTA_MUNICIPALITIES = [
    // City of Toronto & neighbourhoods/boroughs
    "toronto",
    "downtown toronto",
    "north york",
    "scarborough",
    "etobicoke",
    "east york",
    "rexdale",
    "downsview",
    "willowdale",
    "agincourt",
    "don mills",
    "leaside",
    "mimico",
    "weston",
    "west hill",
    "guildwood",
    "malvern",
    "morningside",
    "birch cliff",
    "parkdale",
    "high park",
    "roncesvalles",
    "leslieville",
    "liberty village",
    "islington",
    "long branch",
    "new toronto",
    "alderwood",
    "humberlea",
    "thorncliffe",
    "flemingdon",
    "bayview village",
    "york mills",
    "lawrence park",
    "forest hill",
    "rosedale",
    "yorkville",
    // Peel Region
    "mississauga",
    "brampton",
    "bramalea",
    "caledon",
    "caledon east",
    "caledon village",
    "bolton",
    "malton",
    "streetsville",
    "port credit",
    "cooksville",
    "meadowvale",
    "erin mills",
    "clarkson",
    "lorne park",
    "lakeview",
    "heart lake",
    "chinguacousy",
    "inglewood",
    "palgrave",
    "cheltenham",
    // York Region
    "markham",
    "unionville",
    "milliken",
    "vaughan",
    "woodbridge",
    "kleinburg",
    "maple",
    "concord",
    "thornhill",
    "richmond hill",
    "oak ridges",
    "aurora",
    "newmarket",
    "whitchurch-stouffville",
    "stouffville",
    "gormley",
    "ballantrae",
    "king city",
    "king township",
    "nobleton",
    "schomberg",
    "georgina",
    "keswick",
    "sutton",
    "pefferlaw",
    "east gwillimbury",
    "holland landing",
    "sharon",
    "mount albert",
    "queensville",
    "bradford",
    // Halton Region
    "oakville",
    "bronte",
    "burlington",
    "aldershot",
    "milton",
    "campbellville",
    "halton hills",
    "georgetown",
    "acton",
    "glen williams",
    "norval",
    // Durham Region
    "pickering",
    "ajax",
    "whitby",
    "brooklin",
    "oshawa",
    "clarington",
    "bowmanville",
    "courtice",
    "newcastle",
    "orono",
    "uxbridge",
    "scugog",
    "port perry",
    "beaverton",
    "cannington",
    "sunderland",
    // Region aliases
    "greater toronto area",
    "greater toronto",
    "gta"
  ];

  // Official Canada Post Forward Sortation Areas (FSAs) covering Toronto + Peel + York + Halton + Durham
  const GTA_POSTAL_CODE_RE =
    /\b(?:M\d[A-Z]|L1[B-CEG-Z]|L3[PRSTXYZ]|L4[ABCEGHJKLPSTVWXYZ]|L5[A-Z]|L6[A-Z]|L7[A-CEGJKLMNPRST]|L9[ELNPT]|L0[BCEGHJNP])\s*\d[A-Z]\d\b/i;

  const CANADIAN_POSTAL_CODE_RE = /\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\s*\d[ABCEGHJ-NPRSTV-Z]\d\b/i;

  const ONTARIO_AREA_CODES = new Set([
    "416", "647", "437", "942",
    "905", "289", "365", "742",
    "519", "226", "548", "382",
    "613", "343", "753",
    "705", "249", "683",
    "807"
  ]);

  const REGION_EXPANSIONS = {
    "gta": GTA_MUNICIPALITIES,
    "greater toronto": GTA_MUNICIPALITIES,
    "greater toronto area": GTA_MUNICIPALITIES,
    "metro vancouver": [
      "vancouver", "burnaby", "surrey", "richmond", "coquitlam", "port coquitlam",
      "port moody", "new westminster", "north vancouver", "west vancouver",
      "delta", "langley", "maple ridge", "pitt meadows", "white rock"
    ],
    "greater montreal": [
      "montreal", "montréal", "laval", "longueuil", "brossard", "terrebonne",
      "repentigny", "saint-laurent", "dorval", "pointe-claire", "westmount", "verdun"
    ],
    "nyc": [
      "new york", "manhattan", "brooklyn", "queens", "bronx", "staten island", "nyc"
    ]
  };

  const REGION_ALIASES = {
    "on": ["on", "ontario"],
    "ontario": ["on", "ontario"],
    "bc": ["bc", "british columbia"],
    "british columbia": ["bc", "british columbia"],
    "ab": ["ab", "alberta"],
    "alberta": ["ab", "alberta"],
    "qc": ["qc", "quebec", "québec"],
    "quebec": ["qc", "quebec", "québec"],
    "québec": ["qc", "quebec", "québec"],
    "mb": ["mb", "manitoba"],
    "sk": ["sk", "saskatchewan"],
    "ns": ["ns", "nova scotia"],
    "nb": ["nb", "new brunswick"],
    "nl": ["nl", "newfoundland", "newfoundland and labrador"],
    "pe": ["pe", "pei", "prince edward island"],
    "pei": ["pe", "pei", "prince edward island"],
    "ca": ["canada"],
    "canada": ["canada"],
    "ny": ["ny", "new york"],
    "new york": ["ny", "new york"],
    "tx": ["tx", "texas"],
    "texas": ["tx", "texas"],
    "fl": ["fl", "florida"],
    "florida": ["fl", "florida"],
    "il": ["il", "illinois"],
    "illinois": ["il", "illinois"],
    "wa": ["wa", "washington"],
    "washington": ["wa", "washington"],
    "ma": ["ma", "massachusetts"],
    "massachusetts": ["ma", "massachusetts"],
    "pa": ["pa", "pennsylvania"],
    "pennsylvania": ["pa", "pennsylvania"],
    "oh": ["oh", "ohio"],
    "ohio": ["oh", "ohio"],
    "mi": ["mi", "michigan"],
    "michigan": ["mi", "michigan"],
    "nj": ["nj", "new jersey"],
    "new jersey": ["nj", "new jersey"],
    "ga": ["ga", "georgia"],
    "georgia": ["ga", "georgia"],
    "nc": ["nc", "north carolina"],
    "north carolina": ["nc", "north carolina"],
    "va": ["va", "virginia"],
    "virginia": ["va", "virginia"],
    "az": ["az", "arizona"],
    "arizona": ["az", "arizona"],
    "co": ["co", "colorado"],
    "colorado": ["co", "colorado"],
    "california": ["ca", "california"],
    "uk": ["uk", "united kingdom"],
    "united kingdom": ["uk", "united kingdom"],
    "usa": ["usa", "united states"],
    "us": ["usa", "united states"],
    "united states": ["usa", "united states"]
  };

  const QUALIFIER_TOKENS = new Set([
    "on", "ontario", "bc", "british columbia", "ab", "alberta", "qc", "quebec", "québec",
    "mb", "manitoba", "sk", "saskatchewan", "ns", "nova scotia", "nb", "new brunswick",
    "nl", "newfoundland", "pe", "pei", "prince edward island",
    "canada", "usa", "us", "united states", "uk", "united kingdom",
    "ny", "new york", "tx", "texas", "fl", "florida", "il", "illinois", "wa", "washington",
    "ma", "massachusetts", "pa", "pennsylvania", "oh", "ohio", "mi", "michigan", "nj", "new jersey",
    "ga", "georgia", "nc", "north carolina", "va", "virginia", "az", "arizona", "co", "colorado",
    "california"
  ]);

  const US_STATE_CODES_NO_CA =
    "al|ak|az|ar|co|ct|de|dc|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy";
  const US_STATE_CODES_ALL = `${US_STATE_CODES_NO_CA}|ca`;

  const NON_ONTARIO_MARKERS = [
    /\b(?:united states|usa|united kingdom|australia|new zealand)\b/i,
    new RegExp(`,\\s*(?:${US_STATE_CODES_ALL})\\s*\\d{5}(?:-\\d{4})?\\b`, "i"),
    new RegExp(`,\\s*(?:${US_STATE_CODES_NO_CA})\\b(?:\\s*,\\s*(?:usa|united states))?$`, "i"),
    /,\s*(?:qc|bc|ab|mb|sk|ns|nb|nl|pe)\s+[a-z]\d[a-z]/i,
    /,\s*(?:qc|bc|ab|mb|sk|ns|nb|nl|pe)\b(?:\s*,\s*(?:canada|ca))?$/i,
    /,\s*uk\b(?:\s|$)/i,
    /\b(?:quebec|québec|british columbia|alberta|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland|prince edward island|california|new york state|michigan|pennsylvania|vermont)\b/i
  ];

  // Regions that can conflict with a user-specified qualifier in non-GTA strict mode
  const REGION_DETECTION_PATTERNS = [
    { key: "on", re: /(?:,\s*on(?:\b|\s)|\bontario\b)/i },
    { key: "bc", re: /(?:,\s*bc(?:\b|\s)|\bbritish columbia\b)/i },
    { key: "ab", re: /(?:,\s*ab(?:\b|\s)|\balberta\b)/i },
    { key: "qc", re: /(?:,\s*qc(?:\b|\s)|\bqu[eé]bec\b)/i },
    { key: "mb", re: /(?:,\s*mb(?:\b|\s)|\bmanitoba\b)/i },
    { key: "sk", re: /(?:,\s*sk(?:\b|\s)|\bsaskatchewan\b)/i },
    { key: "ns", re: /(?:,\s*ns(?:\b|\s)|\bnova scotia\b)/i },
    { key: "nb", re: /(?:,\s*nb(?:\b|\s)|\bnew brunswick\b)/i },
    { key: "nl", re: /(?:,\s*nl(?:\b|\s)|\bnewfoundland\b)/i },
    { key: "pe", re: /(?:,\s*(?:pe|pei)(?:\b|\s)|\bprince edward island\b)/i },
    { key: "uk", re: /(?:,\s*uk(?:\b|\s)|\bunited kingdom\b)/i },
    { key: "usa", re: /\b(?:united states|usa)\b/i },
    { key: "us_state", re: new RegExp(`,\\s*(?:${US_STATE_CODES_ALL})\\s*\\d{5}(?:-\\d{4})?\\b`, "i") }
  ];

  const IGNORED_EMAIL_DOMAINS = new Set([
    "example.com",
    "example.org",
    "example.net",
    "domain.com",
    "yourdomain.com",
    "yourcompany.com",
    "company.com",
    "email.com",
    "test.com",
    "test.org",
    "mysite.com",
    "sample.com",
    "website.com",
    "localhost",
    "invalid",
    "wix.com",
    "wixpress.com",
    "wixstatic.com",
    "editorx.com",
    "sentry.io",
    "ingest.sentry.io",
    "sentry.wixpress.com",
    "sentry-next.wixpress.com",
    "squarespace.com",
    "squarespace-cdn.com",
    "godaddy.com",
    "shopify.com",
    "myshopify.com",
    "wordpress.org",
    "wordpress.com",
    "cloudflare.com",
    "googleapis.com",
    "google.com",
    "gstatic.com",
    "googletagmanager.com",
    "doubleclick.net",
    "facebook.com",
    "fb.com",
    "fbcdn.net",
    "meta.com",
    "instagram.com",
    "twitter.com",
    "x.com",
    "youtube.com",
    "linkedin.com",
    "tiktok.com",
    "pinterest.com",
    "snapchat.com",
    "yelp.com",
    "yelp.ca",
    "bbb.org",
    "trustpilot.com",
    "schema.org",
    "w3.org",
    "w3schools.com",
    "gravatar.com",
    "jsdelivr.net",
    "unpkg.com",
    "bootstrapcdn.com",
    "fontawesome.com",
    "typekit.net",
    "jquery.com",
    "adobe.com",
    "lat.com",
    "weebly.com",
    "webflow.com",
    "duda.co",
    "multiscreensite.com",
    "jimdo.com",
    "hubspot.com",
    "mailchimp.com",
    "constantcontact.com",
    "apple.com",
    "microsoft.com",
    "amazon.com",
    "mapbox.com",
    "openstreetmap.org",
    "recaptcha.net",
    "hcaptcha.com",
    "stripe.com",
    "paypal.com",
    "squareup.com",
    "calendly.com",
    "acuityscheduling.com"
  ]);

  const IGNORED_EMAIL_LOCAL_PARTS = new Set([
    "noreply",
    "no-reply",
    "donotreply",
    "do-not-reply",
    "mailer-daemon",
    "postmaster",
    "bounce",
    "bounces",
    "auto-reply",
    "autoreply",
    "notifications",
    "filler",
    "placeholder",
    "yourname",
    "your-email",
    "youremail",
    "name",
    "email",
    "user",
    "example",
    "test",
    "sample",
    "someone",
    "nobody",
    "null",
    "undefined",
    "sentry"
  ]);

  const PREFERRED_EMAIL_PREFIXES = new Set([
    "info",
    "contact",
    "sales",
    "service",
    "services",
    "support",
    "hello",
    "hi",
    "booking",
    "bookings",
    "appointments",
    "office",
    "admin",
    "inquiries",
    "inquiry",
    "quotes",
    "quote",
    "help",
    "team",
    "shop",
    "install",
    "installation"
  ]);

  const BAD_FB_FIRST_SEGMENTS = new Set([
    "",
    "sharer",
    "sharer.php",
    "share",
    "share.php",
    "dialog",
    "plugins",
    "embed",
    "tr",
    "login",
    "login.php",
    "reg",
    "r.php",
    "recover",
    "help",
    "policies",
    "privacy",
    "terms",
    "legal",
    "about",
    "business",
    "ads",
    "developers",
    "hashtag",
    "watch",
    "marketplace",
    "events",
    "gaming",
    "l.php",
    "flx",
    "ajax",
    "checkpoint",
    "photo",
    "photo.php",
    "photos",
    "video",
    "videos",
    "video.php",
    "story.php",
    "permalink.php",
    "posts",
    "notes",
    "live",
    "fundraisers",
    "jobs",
    "offers",
    "settings",
    "notifications",
    "messages",
    "search",
    "directory",
    "lite",
    "mobile",
    "careers",
    "communitystandards",
    "transparency",
    "safety",
    "brand",
    "newsroom",
    "investor",
    "cookies",
    "accessibility",
    "sitemap",
    "intern",
    "api",
    "graph",
    "cdn",
    "static",
    "images",
    "assets",
    "themes",
    "wp-content",
    "wp-includes",
    "index.php",
    "home",
    "pages.php",
    "media",
    "set",
    "wix",
    "squarespace",
    "shopify",
    "godaddy",
    "wordpress",
    "weebly",
    "webflow",
    "elementor",
    "duda",
    "dudamobile",
    "jimdo",
    "bigcommerce",
    "woocommerce",
    "hubspot",
    "mailchimp",
    "canva",
    "stripe",
    "square",
    "squareup",
    "clover",
    "toast",
    "yelp",
    "tripadvisor",
    "trustpilot",
    "bbb",
    "apple",
    "microsoft",
    "amazon",
    "facebook",
    "fb",
    "meta",
    "metaforbusiness",
    "facebookforbusiness",
    "facebookapp",
    "oculus",
    "google",
    "instagram",
    "youtube",
    "twitter",
    "tiktok",
    "linkedin",
    "pinterest",
    "snapchat",
    "whatsapp",
    "messenger",
    "cloudflare",
    "2008",
    "connect",
    "home.php",
    "policy.php",
    "terms.php",
    "cookie",
    "reel",
    "reels",
    "stories",
    "en_us"
  ]);

  const BAD_FB_SUBDOMAINS = new Set([
    "developers",
    "l",
    "lm",
    "static",
    "graph",
    "connect",
    "pixel",
    "ad",
    "ads",
    "about",
    "help",
    "lookaside",
    "external",
    "scontent",
    "video",
    "upload",
    "edge-chat",
    "apps",
    "transparency"
  ]);

  const MULTI_PART_TLDS = new Set([
    "co.uk", "org.uk", "ac.uk", "gov.uk",
    "com.au", "net.au", "org.au",
    "co.nz", "net.nz", "org.nz",
    "on.ca", "bc.ca", "qc.ca", "ab.ca", "mb.ca", "sk.ca", "ns.ca", "nb.ca", "pe.ca", "nl.ca",
    "com.br", "co.jp", "co.in", "com.mx", "co.za"
  ]);

  const FB_TRACKING_PARAMS = new Set([
    "fbclid",
    "mibextid",
    "ref",
    "rdid",
    "share_url",
    "paipv",
    "eav",
    "locale",
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "gclid",
    "__tn__",
    "__cft__[0]",
    "hc_ref",
    "fref"
  ]);

  function escapeRegex(str) {
    return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function stripDiacritics(str) {
    try {
      return String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    } catch {
      return String(str || "");
    }
  }

  function hasWord(haystack, needle) {
    if (!haystack || !needle) return false;
    const h = stripDiacritics(haystack);
    const n = stripDiacritics(needle);
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegex(n)}(?=$|[^a-z0-9])`, "i");
    return re.test(h);
  }

  function normalizeWhitespace(str) {
    return String(str || "")
      .replace(/[\uE000-\uF8FF\u200B-\u200D\uFEFF]/g, "")
      .replace(/\u00A0/g, " ")
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function unwrapGoogleRedirect(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    let current = rawUrl.trim();
    for (let depth = 0; depth < 2; depth++) {
      try {
        const parsed = new URL(current);
        if (
          /^(?:www\.|maps\.)?google\.[a-z.]{2,}$/i.test(parsed.hostname) &&
          parsed.pathname === "/url"
        ) {
          const target = parsed.searchParams.get("q") || parsed.searchParams.get("url");
          if (target && target.trim() !== current) {
            current = target.trim();
            continue;
          }
        }
        return parsed.toString();
      } catch {
        return current;
      }
    }
    return current;
  }

  function isFacebookHost(hostname) {
    const h = String(hostname || "").toLowerCase();
    return (
      h === "facebook.com" ||
      h.endsWith(".facebook.com") ||
      h === "fb.com" ||
      h.endsWith(".fb.com") ||
      h === "fb.me" ||
      h.endsWith(".fb.me")
    );
  }

  function normalizeFacebookUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    let candidate = unwrapGoogleRedirect(rawUrl)
      .replace(/\\u002f/gi, "/")
      .replace(/\\u003f/gi, "?")
      .replace(/\\u003d/gi, "=")
      .replace(/\\u0026/gi, "&")
      .replace(/\\\//g, "/")
      .replace(/&amp;/g, "&")
      .replace(/[),.;'"<>\\]+$/, "")
      .trim();

    if (/^(?:(?:www|m|web|mobile|business|touch)\.)?(?:facebook\.com|fb\.com|fb\.me)\//i.test(candidate)) {
      candidate = "https://" + candidate;
    }

    let parsed;
    try {
      parsed = new URL(candidate);
    } catch {
      return "";
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    if (!isFacebookHost(parsed.hostname)) return "";

    const hostLower = parsed.hostname.toLowerCase();
    const firstSub = hostLower.split(".")[0];
    if (
      (hostLower.endsWith(".facebook.com") || hostLower.endsWith(".fb.com")) &&
      BAD_FB_SUBDOMAINS.has(firstSub)
    ) {
      return "";
    }

    const rawPath = parsed.pathname || "/";
    const segments = rawPath.split("/").filter(Boolean);
    if (segments.length === 0) return "";

    const first = segments[0].toLowerCase();
    if (BAD_FB_FIRST_SEGMENTS.has(first)) return "";

    // Special case: profile.php?id=...
    if (first === "profile.php") {
      const id = parsed.searchParams.get("id");
      if (!id || !/^\d+$/.test(id)) return "";
      return `https://www.facebook.com/profile.php?id=${id}`;
    }

    // Special case: /pages/category/Cat/Name-123/ or /pages/Name/123/
    if (first === "pages") {
      if (segments.length < 2) return "";
      if (segments[1].toLowerCase() === "category") {
        if (segments.length < 4) return "";
        return `https://www.facebook.com/${segments.slice(0, 4).join("/")}`;
      }
      if (BAD_FB_FIRST_SEGMENTS.has(segments[1].toLowerCase())) return "";
      return `https://www.facebook.com/${segments.slice(0, 3).join("/")}`;
    }

    // Special case: /people/Name/1000... or /groups/Name
    if (first === "people" || first === "groups") {
      if (segments.length < 2 || BAD_FB_FIRST_SEGMENTS.has(segments[1].toLowerCase())) return "";
      const maxSegs = first === "people" ? 3 : 2;
      return `https://www.facebook.com/${segments.slice(0, maxSegs).join("/")}`;
    }

    // Special case: /p/Name-123/ or /pg/slug[/about|/posts]
    if (first === "p" || first === "pg") {
      if (segments.length < 2 || BAD_FB_FIRST_SEGMENTS.has(segments[1].toLowerCase())) return "";
      return `https://www.facebook.com/${segments.slice(0, 2).join("/")}`;
    }

    // Standard page handle: https://www.facebook.com/handle
    const handle = segments[0];
    if (
      handle.length < 2 ||
      /^\d{4}$/.test(handle) ||
      /^v\d+\.\d+$/i.test(handle) ||
      /^[a-z]{2}_[a-z]{2}$/i.test(handle) ||
      /\.(php|js|css|png|jpg|jpeg|svg|xml|json)$/i.test(handle)
    ) {
      return "";
    }

    // Remove tracking params if we kept any
    for (const k of Array.from(parsed.searchParams.keys())) {
      if (FB_TRACKING_PARAMS.has(k.toLowerCase()) || k.startsWith("__cft__")) {
        parsed.searchParams.delete(k);
      }
    }

    return `https://www.facebook.com/${handle}`;
  }

  function extractFacebookLinksFromData(links, rawTextOrHtml) {
    const found = new Map();

    function consider(raw, priority) {
      const norm = normalizeFacebookUrl(raw);
      if (!norm) return;
      const key = norm.toLowerCase();
      if (!found.has(key) || found.get(key).priority < priority) {
        found.set(key, { url: norm, priority });
      }
    }

    if (Array.isArray(links)) {
      for (const link of links) {
        consider(link, 20);
      }
    }

    if (typeof rawTextOrHtml === "string" && rawTextOrHtml.length > 0) {
      const unescaped = rawTextOrHtml
        .replace(/\\u002f/gi, "/")
        .replace(/\\u003f/gi, "?")
        .replace(/\\u003d/gi, "=")
        .replace(/\\u0026/gi, "&")
        .replace(/\\\//g, "/");

      const fbRe =
        /https?:\/\/(?:(?:www|m|web|mobile|business|touch)\.)?(?:facebook\.com|fb\.com|fb\.me)\/[a-zA-Z0-9._\-/?=&%]+/gi;
      let match;
      while ((match = fbRe.exec(unescaped)) !== null) {
        consider(match[0], 10);
      }

      // Also catch Google redirect URLs with URL-encoded Facebook targets
      const gRedirRe =
        /https?:\/\/(?:www\.|maps\.)?google\.[a-z.]{2,}\/url\?[^\s"'<>]+/gi;
      while ((match = gRedirRe.exec(unescaped)) !== null) {
        if (/(?:facebook\.com|fb\.com|fb\.me)/i.test(match[0])) {
          consider(match[0], 12);
        }
      }
    }

    return Array.from(found.values())
      .sort((a, b) => b.priority - a.priority)
      .map((item) => item.url);
  }

  function isValidPhoneDigits(digits) {
    if (!digits) return false;
    if (digits.length === 10) {
      if (/^(\d)\1{9}$/.test(digits)) return false;
      if (digits === "1234567890" || digits === "0123456789" || digits === "9876543210") return false;
      const area = digits.slice(0, 3);
      const prefix = digits.slice(3, 6);
      const line = digits.slice(6);
      if (!/^[2-9]\d{2}$/.test(area) || !/^[2-9]\d{2}$/.test(prefix)) return false;
      if (area[1] === "1" && area[2] === "1") return false; // N11 service codes (411, 911, etc.)
      // Filter classic fake North American 555-01xx or 555-5555 placeholders
      if (prefix === "555" && (line === "5555" || (parseInt(line, 10) >= 100 && parseInt(line, 10) <= 199))) {
        return false;
      }
      if (area === "555") return false;
      return true;
    }
    // Allow international numbers (8 to 15 digits, not all same digit)
    if (digits.length >= 8 && digits.length <= 15) {
      if (/^(\d)\1+$/.test(digits)) return false;
      return true;
    }
    return false;
  }

  function formatPhone(rawPhone) {
    if (!rawPhone) return "";
    let cleaned = normalizeWhitespace(String(rawPhone))
      .replace(/^tel:(?:\/\/)?/i, "")
      .trim();
    if (/%[0-9a-f]{2}/i.test(cleaned)) {
      try {
        cleaned = decodeURIComponent(cleaned).trim();
      } catch {
        // Keep raw if malformed percent encoding
      }
    }
    // Strip trailing phone extensions (e.g., "ext. 201", "x12", ";ext=101")
    cleaned = cleaned.replace(/(?:[,;\s]+(?:ext\.?|extension|x)\s*\d{1,6}|;ext=\d{1,6})$/i, "").trim();
    cleaned = cleaned.replace(/[\u2010-\u2015\u2212]/g, "-");

    const hasPlus = cleaned.startsWith("+");
    const digits = cleaned.replace(/\D/g, "");

    if (digits.length === 11 && digits.startsWith("1")) {
      const ten = digits.slice(1);
      if (!isValidPhoneDigits(ten)) return "";
      return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
    }
    if (digits.length === 10 && isValidPhoneDigits(digits)) {
      return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
    }
    if (hasPlus && isValidPhoneDigits(digits)) {
      // Keep clean international format without breaking Sheets
      return normalizeWhitespace(cleaned);
    }
    return "";
  }

  function phoneDigitsKey(phone) {
    const d = String(phone || "").replace(/\D/g, "");
    if (d.length === 11 && d.startsWith("1")) return d.slice(1);
    return d;
  }

  function extractPhonesFromData(text, telLinks, jsonLdPhones, preferOntario) {
    const candidates = new Map();

    function addCandidate(raw, score) {
      const formatted = formatPhone(raw);
      if (!formatted) return;
      const key = phoneDigitsKey(formatted);
      if (!key) return;
      const area = key.length === 10 ? key.slice(0, 3) : "";
      let totalScore = score;
      if (preferOntario && area && ONTARIO_AREA_CODES.has(area)) {
        totalScore += 20;
      }
      // Slight penalty for 800/888/877 toll-free compared to local shop line if both exist
      if (area && /^(800|833|844|855|866|877|888)$/.test(area)) {
        totalScore -= 5;
      }
      if (!candidates.has(key) || candidates.get(key).score < totalScore) {
        candidates.set(key, { formatted, score: totalScore });
      }
    }

    if (Array.isArray(telLinks)) {
      for (const link of telLinks) {
        addCandidate(link, 40);
      }
    }

    if (Array.isArray(jsonLdPhones)) {
      for (const p of jsonLdPhones) {
        addCandidate(p, 35);
      }
    }

    if (typeof text === "string" && text.length > 0) {
      const normText = text.replace(/[\u2010-\u2015\u2212]/g, "-");

      const formattedRe =
        /(?<![\d/])(?:\+?1[\s.-]?)?(?:\(([2-9]\d{2})\)|([2-9]\d{2})[\s.-])[\s.-]*([2-9]\d{2})[\s.-]+(\d{4})(?!\d)/g;
      let match;
      while ((match = formattedRe.exec(normText)) !== null) {
        const area = match[1] || match[2];
        const prefixSlice = normText.slice(Math.max(0, match.index - 18), match.index);
        const isFax = /\bfax\b/i.test(prefixSlice);
        addCandidate(`${area}${match[3]}${match[4]}`, isFax ? 2 : 20);
      }

      const contextRe =
        /(?:\b(?:tel|call|text|phone|cell|mobile|whatsapp|ph|contact)\b[:\s#-]*|\+1\s*)\(?([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-]?(\d{4})(?!\d)/gi;
      while ((match = contextRe.exec(normText)) !== null) {
        addCandidate(`${match[1]}${match[2]}${match[3]}`, 25);
      }

      // International +XX formatted numbers
      const intlRe = /(?<![\d])(\+[2-9]\d{1,2}[\s.-]?\(?\d{1,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4})(?!\d)/g;
      while ((match = intlRe.exec(normText)) !== null) {
        const prefixSlice = normText.slice(Math.max(0, match.index - 18), match.index);
        const isFax = /\bfax\b/i.test(prefixSlice);
        addCandidate(match[1], isFax ? 1 : 15);
      }
    }

    return Array.from(candidates.values())
      .sort((a, b) => b.score - a.score)
      .map((item) => item.formatted);
  }

  function extractRootDomain(urlStr) {
    try {
      const host = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, "");
      const parts = host.split(".");
      if (parts.length >= 3 && MULTI_PART_TLDS.has(parts.slice(-2).join("."))) {
        return parts.slice(-3).join(".");
      }
      if (parts.length >= 2) {
        return parts.slice(-2).join(".");
      }
      return host;
    } catch {
      return "";
    }
  }

  function isValidBusinessEmail(email) {
    if (!email || typeof email !== "string") return false;
    const lower = email.trim().toLowerCase();
    if (lower.length < 6 || lower.length > 100) return false;
    if (!/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,20}$/.test(lower)) return false;

    const [localPart, domain] = lower.split("@");
    if (!localPart || !domain) return false;
    if (
      localPart.startsWith(".") ||
      localPart.endsWith(".") ||
      localPart.includes("..") ||
      domain.startsWith(".") ||
      domain.endsWith(".") ||
      domain.includes("..") ||
      domain.split(".").some((lbl) => !lbl || lbl.startsWith("-") || lbl.endsWith("-"))
    ) {
      return false;
    }
    if (
      /\.(png|jpe?g|gif|svg|webp|avif|heic|bmp|tiff|ico|css|scss|less|js|mjs|cjs|ts|tsx|jsx|map|json|xml|txt|woff2?|ttf|otf|eot|pdf|mp4|webm|zip|gz|tar|wasm)$/i.test(
        domain
      )
    ) {
      return false;
    }
    if (IGNORED_EMAIL_LOCAL_PARTS.has(localPart)) return false;
    if (/^[0-9a-f]{24,}$/i.test(localPart)) return false; // hash-like sentry/tracking IDs

    for (const blocked of IGNORED_EMAIL_DOMAINS) {
      if (domain === blocked || domain.endsWith("." + blocked)) {
        return false;
      }
    }
    return true;
  }

  function extractEmailsFromData(text, mailtoLinks, jsonLdEmails, siteUrl) {
    const candidates = new Map();
    const siteRoot = extractRootDomain(siteUrl || "");

    function consider(raw, baseScore) {
      const stripped = String(raw || "")
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/&#(?:64|x40);|&commat;/gi, "@")
        .replace(/&#(?:46|x2e);/gi, ".")
        .replace(/^mailto:/i, "")
        .split("?")[0];
      // Support multi-recipient mailto links separated by comma or semicolon
      const parts = stripped.split(/[;,]+/);
      for (const part of parts) {
        let cleaned = part.trim();
        try {
          cleaned = decodeURIComponent(cleaned);
        } catch {
          // Keep raw if malformed encoding
        }
        cleaned = cleaned.replace(/^[^a-zA-Z0-9]+/, "").replace(/[^a-zA-Z0-9]+$/, "").toLowerCase();
        if (!isValidBusinessEmail(cleaned)) continue;

        const [localPart, domain] = cleaned.split("@");
        let score = baseScore;
        if (siteRoot && (domain === siteRoot || domain.endsWith("." + siteRoot))) {
          score += 50;
        }
        if (PREFERRED_EMAIL_PREFIXES.has(localPart)) {
          score += 12;
        }

        if (!candidates.has(cleaned) || candidates.get(cleaned).score < score) {
          candidates.set(cleaned, { email: cleaned, score });
        }
      }
    }

    if (Array.isArray(mailtoLinks)) {
      for (const m of mailtoLinks) consider(m, 40);
    }

    if (Array.isArray(jsonLdEmails)) {
      for (const e of jsonLdEmails) consider(e, 35);
    }

    if (typeof text === "string" && text.length > 0) {
      const cleanText = text
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/&#(?:64|x40);|&commat;/gi, "@")
        .replace(/&#(?:46|x2e);/gi, ".");

      const emailRe = /\b[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,20}\b/g;
      let match;
      while ((match = emailRe.exec(cleanText)) !== null) {
        consider(match[0], 15);
      }

      // Percent-encoded emails in text (e.g. %20sales%40torontodash.ca)
      const pctEmailRe = /(?:%20)*[a-zA-Z0-9._%+\-]+%40[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,20}\b/gi;
      while ((match = pctEmailRe.exec(cleanText)) !== null) {
        consider(match[0], 15);
      }

      // Bracketed obfuscated emails: "info [at] shop.ca", "info (at) shop [dot] ca"
      const bracketObfRe =
        /\b([a-zA-Z0-9._%+\-]+)\s*[\[\(\{]\s*at\s*[\]\)\}]\s*([a-zA-Z0-9\-]+(?:\s*(?:\.|[\[\(\{]\s*dot\s*[\]\)\}])\s*[a-zA-Z0-9\-]+)+)\b/gi;
      while ((match = bracketObfRe.exec(cleanText)) !== null) {
        const domain = match[2]
          .replace(/\s*[\[\(\{]\s*dot\s*[\]\)\}]\s*/gi, ".")
          .replace(/\s*\.\s*/g, ".");
        consider(`${match[1]}@${domain}`, 14);
      }

      // Spaced literal @ obfuscation: "info @ shop.ca"
      const spacedAtRe = /\b([a-zA-Z0-9._%+\-]+)\s+@\s+([a-zA-Z0-9.\-]+\.[a-zA-Z]{2,20})\b/g;
      while ((match = spacedAtRe.exec(cleanText)) !== null) {
        consider(`${match[1]}@${match[2]}`, 13);
      }
    }

    return Array.from(candidates.values())
      .sort((a, b) => b.score - a.score)
      .map((item) => item.email);
  }

  function addressCityHaystack(cleanAddr) {
    const parts = cleanAddr.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && /^\d/.test(parts[0])) {
      return parts.slice(1).join(", ").toLowerCase();
    }
    return cleanAddr.toLowerCase();
  }

  function matchesStrictLocation(address, locationQuery, extraCitiesCsv) {
    const cleanAddr = normalizeWhitespace(address);
    const cleanLoc = normalizeWhitespace(locationQuery);
    if (!cleanLoc) return { match: true, reason: "No location filter set" };
    if (!cleanAddr) return { match: false, reason: "Missing address" };

    const lowerAddr = cleanAddr.toLowerCase();
    const cityHaystack = addressCityHaystack(cleanAddr);
    const lowerLoc = cleanLoc.toLowerCase();

    const extraCities = String(extraCitiesCsv || "")
      .split(/[,;\n]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    // Special GTA / Greater Toronto Area logic
    // Activates for "Toronto, GTA", "GTA", "Greater Toronto", "Toronto", "Toronto, ON"
    // so any business located inside Toronto or anywhere in the GTA is always accepted!
    const isExplicitNonOntarioToronto = /\b(?:oh|ohio|nsw|australia|usa|us|united states)\b/i.test(lowerLoc);
    const isGtaQuery =
      !isExplicitNonOntarioToronto &&
      (/\bgta\b/i.test(lowerLoc) ||
        /\bgreater toronto\b/i.test(lowerLoc) ||
        hasWord(lowerLoc, "toronto"));

    if (isGtaQuery) {
      // Guard against non-Ontario US states / other Canadian provinces / other countries
      // (Note: ", CA" at end of a Canadian address means Canada, NOT California!)
      for (const badRe of NON_ONTARIO_MARKERS) {
        if (badRe.test(cleanAddr)) {
          return { match: false, reason: "Outside Ontario / Canada" };
        }
      }

      // 1. Check user-specified extra allowed cities first (overrides postal restriction)
      for (const extra of extraCities) {
        if (hasWord(cityHaystack, extra)) {
          return { match: true, reason: `Matched extra city: ${extra}` };
        }
      }

      // 2. Check GTA postal code (handles ANY GTA street/plaza/neighbourhood automatically!)
      const postalMatch = cleanAddr.match(GTA_POSTAL_CODE_RE);
      if (postalMatch) {
        return { match: true, reason: `Matched GTA postal code: ${postalMatch[0].toUpperCase()}` };
      }

      // If a Canadian postal code IS present and it is NOT a GTA FSA (e.g. L8N Hamilton, K1P Ottawa, L4M Barrie), reject
      const anyCaPostal = cleanAddr.match(CANADIAN_POSTAL_CODE_RE);
      if (anyCaPostal) {
        return { match: false, reason: `Outside GTA postal area (${anyCaPostal[0].toUpperCase()})` };
      }

      // 3. No postal code present (e.g. service area / partial address): check GTA cities & neighbourhoods
      // Use cityHaystack so a street name like "200 Toronto St, Barrie, ON" does not falsely match Toronto.
      if (/,\s*york\s*,\s*on\b/i.test(cleanAddr)) {
        return { match: true, reason: "Matched GTA area: York, ON" };
      }
      for (const city of GTA_MUNICIPALITIES) {
        if (hasWord(cityHaystack, city)) {
          return { match: true, reason: `Matched GTA area: ${city}` };
        }
      }

      return { match: false, reason: "Address not in Toronto / GTA" };
    }

    // Check other regional expansions (Metro Vancouver, Greater Montreal, NYC)
    for (const [regionKey, cities] of Object.entries(REGION_EXPANSIONS)) {
      if (hasWord(lowerLoc, regionKey)) {
        if (regionKey === "metro vancouver" && (/\b(?:united states|usa)\b/i.test(cleanAddr) || /,\s*wa(?:\b|\s)/i.test(cleanAddr))) {
          return { match: false, reason: "Outside Metro Vancouver (BC)" };
        }
        if (regionKey === "greater montreal" && /\b(?:united states|usa)\b/i.test(cleanAddr)) {
          return { match: false, reason: "Outside Greater Montreal (QC)" };
        }
        const allowed = new Set([...cities, ...extraCities]);
        for (const city of allowed) {
          if (hasWord(cityHaystack, city)) {
            return { match: true, reason: `Matched ${regionKey}: ${city}` };
          }
        }
        return { match: false, reason: `Address not in ${regionKey}` };
      }
    }

    // Generic strict location matching for any city/region/province/country
    const rawTokens = lowerLoc
      .split(/[,;/|]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const primaryTokens = [];
    const qualifierTokens = [];

    for (const token of rawTokens) {
      if (QUALIFIER_TOKENS.has(token)) {
        qualifierTokens.push(token);
      } else {
        primaryTokens.push(token);
      }
    }

    // Extra allowed cities always take precedence (e.g., "Ottawa, ON" + extra "Gatineau")
    for (const extra of extraCities) {
      if (hasWord(cityHaystack, extra)) {
        return { match: true, reason: `Matched extra city: ${extra}` };
      }
    }

    const allPrimary = [...primaryTokens];

    // If qualifier (like ON / Ontario / BC / AB) is specified, guard against conflicting regions!
    if (qualifierTokens.length > 0) {
      for (const q of qualifierTokens) {
        const aliases = REGION_ALIASES[q] || [q];
        const qMatched = aliases.some((a) => hasWord(lowerAddr, a));
        // If Ontario was specified, guard against non-Ontario US/CA/UK regions
        if ((q === "on" || q === "ontario") && NON_ONTARIO_MARKERS.some((re) => re.test(cleanAddr))) {
          return { match: false, reason: "Outside Ontario" };
        }
        if (allPrimary.length === 0 && !qMatched) {
          return { match: false, reason: `Address missing region "${q}"` };
        }
        if (!qMatched) {
          // Check if the address explicitly specifies a DIFFERENT province/state/country
          const allowedKeys = new Set(aliases);
          const isUsQualifier = new RegExp(`^(?:usa|us|united states|${US_STATE_CODES_ALL})$`, "i").test(q) ||
            ["new york", "texas", "florida", "illinois", "washington", "massachusetts", "pennsylvania", "ohio", "michigan", "new jersey", "georgia", "north carolina", "virginia", "arizona", "colorado", "california"].includes(q);
          for (const det of REGION_DETECTION_PATTERNS) {
            if (det.re.test(cleanAddr)) {
              if (allowedKeys.has(det.key)) continue;
              if (isUsQualifier && (det.key === "usa" || det.key === "us_state")) continue;
              if (q === "canada" || q === "ca") {
                if (["on", "bc", "ab", "qc", "mb", "sk", "ns", "nb", "nl", "pe"].includes(det.key)) continue;
              }
              return { match: false, reason: `Address outside "${q.toUpperCase()}"` };
            }
          }
          // Also check if another US state abbreviation appears at the end (e.g. "Vancouver, WA")
          if (!isUsQualifier && new RegExp(`,\\s*(?:${US_STATE_CODES_NO_CA})\\b`, "i").test(cleanAddr)) {
            return { match: false, reason: `Address outside "${q.toUpperCase()}"` };
          }
        }
      }
    }

    if (allPrimary.length > 0) {
      for (const target of allPrimary) {
        if (hasWord(cityHaystack, target)) {
          return { match: true, reason: `Matched "${target}"` };
        }
      }
      return { match: false, reason: `Address does not match "${locationQuery}"` };
    }

    return { match: true, reason: "Matched region qualifier" };
  }

  function mergeLeadData(mapsData, websiteData, options) {
    const opts = options || {};
    const preferOntario = opts.preferOntario !== false;

    const name = normalizeWhitespace((mapsData && mapsData.name) || "");
    const address = normalizeWhitespace((mapsData && mapsData.address) || "");
    const mapsPhone = formatPhone((mapsData && mapsData.phone) || "");
    const mapsWebsite = unwrapGoogleRedirect((mapsData && mapsData.website) || "");
    const mapsFacebook =
      normalizeFacebookUrl((mapsData && mapsData.facebook) || "") ||
      normalizeFacebookUrl(mapsWebsite);
    const mapsEmail =
      mapsData && mapsData.email
        ? extractEmailsFromData("", [mapsData.email], [], mapsWebsite)[0] || ""
        : "";

    let websitePhone = "";
    let websiteEmail = "";
    let websiteFacebook = "";
    let websiteUsed = false;

    if (websiteData && websiteData.scanned) {
      websiteUsed = true;
      const webPhones = extractPhonesFromData(
        websiteData.text || "",
        websiteData.telLinks || [],
        websiteData.jsonLdPhones || [],
        preferOntario
      );
      websitePhone = webPhones[0] || "";

      const webEmails = extractEmailsFromData(
        websiteData.text || "",
        websiteData.mailtoLinks || [],
        websiteData.jsonLdEmails || [],
        websiteData.url || mapsWebsite
      );
      websiteEmail = webEmails[0] || "";

      const candidateFbLinks = Array.isArray(websiteData.fbLinks) ? [...websiteData.fbLinks] : [];
      if (websiteData.url && isFacebookWebsite(websiteData.url)) {
        candidateFbLinks.unshift(websiteData.url);
      }
      const webFbs = extractFacebookLinksFromData(
        candidateFbLinks,
        websiteData.rawHtml || ""
      );
      websiteFacebook = webFbs[0] || "";
    }

    // Website-first priority rule:
    // If business has a website and we found phone/FB/email on the website, take website's first;
    // otherwise seamlessly fall back to Google Maps data!
    const phone = websitePhone || mapsPhone || "";
    const email = websiteEmail || mapsEmail || "";
    const facebook = websiteFacebook || mapsFacebook || "";

    const source = websiteUsed
      ? (websitePhone || websiteEmail || websiteFacebook ? "Website + Maps" : "Maps (Website empty)")
      : "Google Maps";

    return {
      name,
      phone,
      email,
      facebook,
      address,
      website: mapsWebsite,
      placeUrl: (mapsData && mapsData.placeUrl) || "",
      source,
      phoneFrom: websitePhone ? "website" : (mapsPhone ? "maps" : ""),
      fbFrom: websiteFacebook ? "website" : (mapsFacebook ? "maps" : "")
    };
  }

  function isFacebookWebsite(urlStr) {
    if (!urlStr || typeof urlStr !== "string") return false;
    let candidate = unwrapGoogleRedirect(urlStr).trim();
    if (/^(?:(?:www|m|web|mobile|business|touch)\.)?(?:facebook\.com|fb\.com|fb\.me)(?:\/|$)/i.test(candidate)) {
      candidate = "https://" + candidate;
    }
    try {
      return isFacebookHost(new URL(candidate).hostname);
    } catch {
      return false;
    }
  }

  function isScannableWebsite(urlStr) {
    if (!urlStr || typeof urlStr !== "string") return false;
    try {
      const u = new URL(unwrapGoogleRedirect(urlStr));
      if (u.protocol !== "http:" && u.protocol !== "https:") return false;
      const host = u.hostname.toLowerCase();
      // Never open localhost / loopback / private LAN URLs
      if (
        host === "localhost" ||
        host === "0.0.0.0" ||
        host === "::1" ||
        host === "[::1]" ||
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(?:1[6-9]|2\d|3[01])\./.test(host)
      ) {
        return false;
      }
      const pathname = (u.pathname || "").toLowerCase();
      // Never open downloadable files / binary assets in a browser tab
      if (/\.(pdf|zip|rar|7z|exe|dmg|msi|docx?|xlsx?|pptx?|csv|mp4|mp3|mov|avi|png|jpe?g|gif|webp|svg)$/i.test(pathname)) {
        return false;
      }
      // Don't scan Google Maps or social-only platforms as business websites
      const skipHosts = [
        "google.com",
        "google.ca",
        "maps.google.com",
        "goo.gl",
        "g.page",
        "instagram.com",
        "youtube.com",
        "youtu.be",
        "tiktok.com",
        "twitter.com",
        "x.com",
        "linkedin.com",
        "pinterest.com",
        "reddit.com",
        "wa.me",
        "whatsapp.com",
        "t.me",
        "yelp.com",
        "yelp.ca",
        "yellowpages.ca",
        "yellowpages.com",
        "play.google.com",
        "apps.apple.com"
      ];
      if (isFacebookHost(host)) return false;
      if (skipHosts.some((h) => host === h || host.endsWith("." + h))) return false;
      return true;
    } catch {
      return false;
    }
  }

  const SHARED_HOST_DOMAINS = new Set([
    "facebook.com",
    "fb.com",
    "fb.me",
    "instagram.com",
    "youtube.com",
    "youtu.be",
    "tiktok.com",
    "twitter.com",
    "x.com",
    "linkedin.com",
    "yelp.com",
    "yelp.ca",
    "yellowpages.ca",
    "yellowpages.com",
    "google.com",
    "google.ca",
    "goo.gl",
    "g.page",
    "business.site",
    "wixsite.com",
    "square.site",
    "linktr.ee",
    "shopify.com",
    "myshopify.com",
    "wordpress.com",
    "blogspot.com",
    "weebly.com",
    "godaddysites.com",
    "webflow.io",
    "carrd.co",
    "github.io",
    "vercel.app",
    "netlify.app",
    "sites.google.com",
    "wa.me",
    "whatsapp.com"
  ]);

  const GENERIC_SINGLE_BRAND_WORDS = new Set([
    "dashcam",
    "dashcams",
    "auto",
    "automotive",
    "car",
    "cars",
    "tint",
    "tinting",
    "audio",
    "stereo",
    "detailing",
    "glass",
    "tire",
    "tires",
    "motors",
    "garage",
    "service",
    "services",
    "repair",
    "repairs",
    "shop",
    "center",
    "centre",
    "install",
    "installation",
    "installations",
    "installer",
    "installers",
    "electronics",
    "accessories",
    "custom",
    "customs",
    "performance",
    "mobile",
    "express",
    "pro",
    "plus",
    "best"
  ]);

  const BRANCH_AND_LOCATION_SUFFIXES = Array.from(
    new Set([
      ...GTA_MUNICIPALITIES,
      "york",
      "peel",
      "halton",
      "durham",
      "ontario",
      "on",
      "canada",
      "ca",
      "ottawa",
      "hamilton",
      "barrie",
      "london",
      "kitchener",
      "waterloo",
      "cambridge",
      "guelph",
      "vancouver",
      "calgary",
      "edmonton",
      "montreal",
      "winnipeg",
      "downtown",
      "uptown",
      "midtown",
      "east",
      "west",
      "north",
      "south",
      "central",
      "branch",
      "location",
      "store",
      "headquarters",
      "hq"
    ])
  ).sort((a, b) => b.length - a.length);

  const LEGAL_SUFFIX_RE = /\b(?:inc|incorporated|ltd|limited|llc|l\.l\.c|corp|corporation|co|company|group|enterprises)\b\.?$/i;

  function normalizeBrandKey(rawName) {
    const base = stripDiacritics(normalizeWhitespace(rawName))
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/['’`]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();

    if (!base) return "";

    // Strip legal suffix first for clean full-name fallback
    let fullClean = base.replace(LEGAL_SUFFIX_RE, "").trim();
    if (!fullClean) fullClean = base;

    let core = fullClean;
    // Iteratively strip trailing location / branch / directional / unit-number / legal suffixes
    // e.g. "Super Car Shop - Mississauga (ON) Inc." -> "super car shop"
    for (let pass = 0; pass < 6; pass++) {
      const before = core;
      core = core.replace(LEGAL_SUFFIX_RE, "").trim();
      core = core.replace(/\s+(?:location|branch|store|unit|suite|no|number|#)?\s*\d{1,3}$/i, "").trim();

      for (const suffix of BRANCH_AND_LOCATION_SUFFIXES) {
        const cleanSuffix = stripDiacritics(suffix).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        if (!cleanSuffix) continue;
        if (core.endsWith(" " + cleanSuffix)) {
          const candidate = core
            .slice(0, -(cleanSuffix.length + 1))
            .replace(/\s+(?:of|in|at|on|by|near|the)$/i, "")
            .trim();
          if (candidate) {
            core = candidate;
            break;
          }
        }
      }

      if (core === before) break;
    }

    // Safety guard: never collapse to a single generic category word like "dashcam" or "auto"
    const coreWords = core.split(" ").filter(Boolean);
    if (
      core.length < 4 ||
      (coreWords.length === 1 && GENERIC_SINGLE_BRAND_WORDS.has(coreWords[0]))
    ) {
      return fullClean;
    }

    return core;
  }

  function extractBusinessDomainKey(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    const unwrapped = unwrapGoogleRedirect(rawUrl);
    try {
      const parsed = new URL(unwrapped);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (!host || !host.includes(".")) return "";
      for (const shared of SHARED_HOST_DOMAINS) {
        if (host === shared || host.endsWith("." + shared)) return "";
      }
      return extractRootDomain(parsed.toString());
    } catch {
      return "";
    }
  }

  function extractCanonicalPlaceId(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    const dataIdMatch = rawUrl.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    if (dataIdMatch) return dataIdMatch[1].toLowerCase();
    return "";
  }

  function areSameBusiness(a, b) {
    if (!a || !b) return { same: false, reason: "" };

    const idA = extractCanonicalPlaceId(a.placeUrl);
    const idB = extractCanonicalPlaceId(b.placeUrl);
    if (idA && idB && idA === idB) {
      return { same: true, reason: "Same Google Maps listing" };
    }

    const brandA = normalizeBrandKey(a.name);
    const brandB = normalizeBrandKey(b.name);
    if (brandA && brandB && brandA === brandB) {
      return { same: true, reason: `Same business/brand (${brandA})` };
    }

    const phoneA = phoneDigitsKey(a.phone);
    const phoneB = phoneDigitsKey(b.phone);
    if (phoneA && phoneB && phoneA.length >= 10 && phoneA === phoneB) {
      return { same: true, reason: "Same phone number across branches" };
    }

    const domA = extractBusinessDomainKey(a.website);
    const domB = extractBusinessDomainKey(b.website);
    if (domA && domB && domA === domB) {
      return { same: true, reason: `Same company website (${domA})` };
    }

    return { same: false, reason: "" };
  }

  function getLeadDedupeKey(lead) {
    const brandKey = normalizeBrandKey(lead && lead.name);
    if (brandKey) return `brand:${brandKey}`;
    const phoneKey = phoneDigitsKey(lead && lead.phone);
    if (phoneKey) return `phone:${phoneKey}`;
    const domKey = extractBusinessDomainKey(lead && lead.website);
    if (domKey) return `domain:${domKey}`;
    if (lead && lead.placeUrl) return String(lead.placeUrl).split("?")[0].toLowerCase();
    return "";
  }

  function cleanCell(val) {
    return normalizeWhitespace(val);
  }

  function leadsToTsv(leads, includeHeader) {
    const rows = [];
    if (includeHeader) {
      rows.push(["Name", "Phone Number", "Email", "Facebook Link", "Address"].join("\t"));
    }
    for (const lead of leads || []) {
      rows.push(
        [
          cleanCell(lead.name),
          cleanCell(lead.phone),
          cleanCell(lead.email),
          cleanCell(lead.facebook),
          cleanCell(lead.address)
        ].join("\t")
      );
    }
    return rows.join("\n");
  }

  function csvEscape(val) {
    const str = cleanCell(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function leadsToCsv(leads) {
    const header = ["Name", "Phone Number", "Email", "Facebook Link", "Address"].join(",");
    const body = (leads || []).map((lead) =>
      [lead.name, lead.phone, lead.email, lead.facebook, lead.address].map(csvEscape).join(",")
    );
    return [header, ...body].join("\n");
  }

  function parseSearchJobs(rawText, defaultLocation) {
    const lines = String(rawText || "").split(/[\r\n]+/);
    const jobs = [];
    const seen = new Set();
    const fallbackLoc = normalizeWhitespace(defaultLocation);

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;

      let category = "";
      let location = fallbackLoc;

      // Support separators: "|", "->", "—", or tab
      const sepMatch = line.match(/^(.+?)(?:\s*\|\s*|\s*->\s*|\s*—\s*|\t+)(.+)$/);
      if (sepMatch) {
        category = normalizeWhitespace(sepMatch[1]);
        location = normalizeWhitespace(sepMatch[2]) || fallbackLoc;
      } else {
        category = normalizeWhitespace(line);
      }

      if (!category) continue;
      const key = `${category.toLowerCase()}|${location.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push({ category, location });
    }
    return jobs;
  }

  function buildGoogleMapsSearchUrl(category, location) {
    const q = location ? `${category} in ${location}` : category;
    return `https://www.google.com/maps/search/${encodeURIComponent(q.trim())}/?hl=en`;
  }

  return {
    GTA_MUNICIPALITIES,
    ONTARIO_AREA_CODES,
    normalizeWhitespace,
    unwrapGoogleRedirect,
    isFacebookHost,
    isFacebookWebsite,
    isScannableWebsite,
    normalizeFacebookUrl,
    extractFacebookLinksFromData,
    formatPhone,
    phoneDigitsKey,
    extractPhonesFromData,
    isValidBusinessEmail,
    extractEmailsFromData,
    matchesStrictLocation,
    mergeLeadData,
    normalizeBrandKey,
    extractBusinessDomainKey,
    areSameBusiness,
    getLeadDedupeKey,
    leadsToTsv,
    leadsToCsv,
    parseSearchJobs,
    buildGoogleMapsSearchUrl
  };
});
