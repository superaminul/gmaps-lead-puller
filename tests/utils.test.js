const test = require("node:test");
const assert = require("node:assert/strict");
const U = require("../utils.js");

test("matchesStrictLocation: accepts all Toronto & GTA cities and rejects outside areas", () => {
  const validGta = [
    "1234 Yonge St, Toronto, ON M4T 1W5, Canada",
    "1234 Yonge St, Toronto, ON M4T 1W5, CA",
    "4500 Dixie Rd, Mississauga, ON L4W 1V7, Canada",
    "7800 Weston Rd, Woodbridge, ON L4L 1A6, Canada",
    "2500 Highway 7, Vaughan, ON L4K 1W8, Canada",
    "3100 Steeles Ave E, Markham, ON L3R 8T3, Canada",
    "2000 Lawrence Ave E, Scarborough, ON M1R 2Z1, Canada",
    "5500 Dundas St W, Etobicoke, ON M9B 1B5, Canada",
    "100 Steeles Ave W, Brampton, ON L6Y 0B1, Canada",
    "450 Speers Rd, Oakville, ON L6K 2G2, Canada",
    "900 Champlain Ave, Whitby, ON L1N 6K9, Canada",
    "1500 Simcoe St N, Oshawa, ON L1G 4X7, Canada",
    "9500 Yonge St, Richmond Hill, ON L4C 5G9, Canada",
    "100 Main St, Kleinburg, ON L0J 1C0, Canada",
    "2200 Finch Ave W, Downsview, ON, Canada",
    "55 Martin Grove Rd, Rexdale, ON, Canada",
    "888 Unit 5, ON L5B 2C9",
    "Serves Mississauga and nearby areas"
  ];

  for (const addr of validGta) {
    const res = U.matchesStrictLocation(addr, "toronto,GTA");
    assert.equal(res.match, true, `Expected GTA match for: ${addr} (${res.reason})`);
    // Also works if user just wrote "Toronto" or "Toronto, ON"
    const resToronto = U.matchesStrictLocation(addr, "Toronto, ON");
    assert.equal(resToronto.match, true, `Expected GTA match under 'Toronto, ON' for: ${addr}`);
  }

  const invalidNonGta = [
    "500 Rue Sainte-Catherine, Montreal, QC H3B 1A7, Canada",
    "100 Bank St, Ottawa, ON K1P 5N4, Canada",
    "50 Bayfield St, Barrie, ON L4M 3A5, Canada",
    "400 Main St, Buffalo, NY 14202, United States",
    "1200 E Holt Blvd, Ontario, CA 91761, USA",
    "50 King St E, Hamilton, ON L8N 1A6, Canada",
    "200 Wellington St, London, ON N6B 2L3, Canada"
  ];

  for (const addr of invalidNonGta) {
    const res = U.matchesStrictLocation(addr, "Toronto, GTA");
    assert.equal(res.match, false, `Expected GTA rejection for: ${addr}`);
  }

  // Extra allowed city override works
  const hamiltonWithExtra = U.matchesStrictLocation(
    "50 King St E, Hamilton, ON L8N 1A6, Canada",
    "Toronto, GTA",
    "Hamilton, Barrie"
  );
  assert.equal(hamiltonWithExtra.match, true);
});

test("matchesStrictLocation: works for arbitrary non-GTA cities", () => {
  assert.equal(
    U.matchesStrictLocation("123 8 Ave SW, Calgary, AB T2P 1B4, Canada", "Calgary, AB").match,
    true
  );
  assert.equal(
    U.matchesStrictLocation("123 Jasper Ave, Edmonton, AB T5J 1N9, Canada", "Calgary, AB").match,
    false
  );
});

test("extractPhonesFromData: formats cleanly, ignores placeholders, prefers Ontario", () => {
  const phones = U.extractPhonesFromData(
    "Call us at 1-800-555-5555 or 123-456-7890 or local +1 647-812-3490 or toll free 888-234-5678",
    ["tel:+14169012233"],
    [],
    true
  );
  assert.equal(phones[0], "(416) 901-2233");
  assert.ok(phones.includes("(647) 812-3490"));
  assert.ok(!phones.some((p) => p.includes("555-5555")));
  assert.ok(!phones.some((p) => p.includes("123")));
  // Must not start with '+' for North American numbers (avoids Google Sheets formula error)
  assert.ok(!phones[0].startsWith("+"));
});

test("extractEmailsFromData: ranks domain & mailto emails first and filters junk", () => {
  const emails = U.extractEmailsFromData(
    "Contact support@wixpress.com, logo@2x.png, noreply@gtadashcam.ca, random@gmail.com, sales@gtadashcam.ca",
    ["mailto:info@gtadashcam.ca?subject=Quote"],
    [],
    "https://www.gtadashcam.ca/"
  );
  assert.equal(emails[0], "info@gtadashcam.ca");
  assert.ok(emails.includes("sales@gtadashcam.ca"));
  assert.ok(!emails.includes("support@wixpress.com"));
  assert.ok(!emails.includes("noreply@gtadashcam.ca"));
  assert.ok(!emails.some((e) => e.endsWith(".png")));
});

test("extractFacebookLinksFromData: normalizes valid pages and rejects share/tracker/builder links", () => {
  const links = U.extractFacebookLinksFromData(
    [
      "https://www.facebook.com/sharer/sharer.php?u=https://example.com",
      "https://www.facebook.com/tr?id=123456&ev=PageView",
      "https://www.facebook.com/wix",
      "https://m.facebook.com/TorontoDashcamPro/?fbclid=IwAR123&ref=page_internal"
    ],
    '<a href="https://facebook.com/plugins/like.php">Like</a>'
  );
  assert.deepEqual(links, ["https://www.facebook.com/TorontoDashcamPro"]);
});

test("mergeLeadData: follows Website-First rule with Google Maps fallback", () => {
  // Case 1: Website has phone, email & FB -> website values win
  const withWeb = U.mergeLeadData(
    {
      name: "GTA Dashcam Experts",
      address: "1234 Kennedy Rd, Scarborough, ON M1P 2L2",
      phone: "+1 416-222-3333",
      website: "https://gtadashcam.ca",
      facebook: ""
    },
    {
      scanned: true,
      url: "https://gtadashcam.ca",
      telLinks: ["tel:+16479998877"],
      mailtoLinks: ["mailto:hello@gtadashcam.ca"],
      fbLinks: ["https://www.facebook.com/gtadashcamexperts/?ref=br_rs"],
      text: "Call (647) 999-8877",
      rawHtml: ""
    },
    { preferOntario: true }
  );
  assert.equal(withWeb.phone, "(647) 999-8877");
  assert.equal(withWeb.email, "hello@gtadashcam.ca");
  assert.equal(withWeb.facebook, "https://www.facebook.com/gtadashcamexperts");
  assert.equal(withWeb.source, "Website + Maps");

  // Case 2: Website has email only -> phone falls back to Maps
  const partialWeb = U.mergeLeadData(
    {
      name: "North York Auto Tech",
      address: "55 Finch Ave W, North York, ON M2N 2H2",
      phone: "+1 416-777-8899",
      website: "https://nyautotech.ca"
    },
    {
      scanned: true,
      url: "https://nyautotech.ca",
      telLinks: [],
      mailtoLinks: ["mailto:service@nyautotech.ca"],
      fbLinks: [],
      text: "Email us for dashcam installs",
      rawHtml: ""
    },
    { preferOntario: true }
  );
  assert.equal(partialWeb.phone, "(416) 777-8899");
  assert.equal(partialWeb.email, "service@nyautotech.ca");

  // Case 3: No website, or Maps website IS a Facebook link
  const noWebFbOnly = U.mergeLeadData(
    {
      name: "Brampton Mobile Dashcam",
      address: "200 Main St N, Brampton, ON L6V 1P1",
      phone: "+1 905-444-5566",
      website: "https://www.facebook.com/BramptonDashcam/"
    },
    null,
    { preferOntario: true }
  );
  assert.equal(noWebFbOnly.phone, "(905) 444-5566");
  assert.equal(noWebFbOnly.facebook, "https://www.facebook.com/BramptonDashcam");
  assert.equal(noWebFbOnly.source, "Google Maps");
});

test("leadsToTsv & parseSearchJobs: exact 5 columns and clean batch parsing", () => {
  const tsv = U.leadsToTsv(
    [
      {
        name: "Shop\tOne",
        phone: "(416) 321-6543",
        email: "info@shopone.ca",
        facebook: "https://www.facebook.com/shopone",
        address: "100 King St W,\nToronto, ON"
      }
    ],
    true
  );
  const lines = tsv.split("\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[0], "Name\tPhone Number\tEmail\tFacebook Link\tAddress");
  assert.equal(
    lines[1],
    "Shop One\t(416) 321-6543\tinfo@shopone.ca\thttps://www.facebook.com/shopone\t100 King St W, Toronto, ON"
  );

  const jobs = U.parseSearchJobs(
    `
    # Priority list
    dashcam installation | Toronto, GTA
    window tinting -> Mississauga, ON
    remote car starter
    `,
    "Toronto, GTA"
  );
  assert.deepEqual(jobs, [
    { category: "dashcam installation", location: "Toronto, GTA" },
    { category: "window tinting", location: "Mississauga, ON" },
    { category: "remote car starter", location: "Toronto, GTA" }
  ]);
});

test("Cross-city GTA brand & branch deduplication: picks only 1 branch per company without false positives", () => {
  // Same brand with different GTA city suffixes
  assert.equal(U.normalizeBrandKey("Super Car Shop Toronto"), "super car shop");
  assert.equal(U.normalizeBrandKey("Super Car Shop Mississauga"), "super car shop");
  assert.equal(U.normalizeBrandKey("Super Car Shop - Scarborough"), "super car shop");
  assert.equal(U.normalizeBrandKey("Super Car Shop (Vaughan) Inc."), "super car shop");
  assert.equal(U.normalizeBrandKey("Super Car Shop of North York"), "super car shop");

  // Same business across two GTA cities -> detected as duplicate!
  assert.equal(
    U.areSameBusiness(
      {
        name: "Super Car Shop Toronto",
        phone: "(416) 222-3333",
        website: "https://supercarshop.ca/toronto",
        address: "100 Yonge St, Toronto, ON M5C 1W4"
      },
      {
        name: "Super Car Shop Mississauga",
        phone: "(905) 444-5555",
        website: "https://supercarshop.ca/mississauga",
        address: "4500 Dixie Rd, Mississauga, ON L4W 1V7"
      }
    ).same,
    true
  );

  // Exact same brand name in two cities even with different phones & no website -> duplicate!
  assert.equal(
    U.areSameBusiness(
      { name: "Super Car Shop", phone: "(416) 111-2222", website: "", address: "Toronto, ON" },
      { name: "Super Car Shop", phone: "(905) 333-4444", website: "", address: "Mississauga, ON" }
    ).same,
    true
  );

  // Different branch names sharing the same company website -> duplicate!
  assert.equal(
    U.areSameBusiness(
      { name: "Best Buy Geek Squad - Eaton Centre", phone: "(416) 111-2222", website: "https://www.bestbuy.ca/en-ca/services" },
      { name: "Geek Squad Square One", phone: "(905) 999-8888", website: "https://bestbuy.ca/locations/square-one" }
    ).same,
    true
  );

  // Different small shops on a shared builder domain (wixsite.com) -> NOT falsely deduped!
  assert.equal(
    U.areSameBusiness(
      { name: "Alpha Dashcam", phone: "(416) 234-5678", website: "https://alpha.wixsite.com/home" },
      { name: "Beta Car Audio", phone: "(905) 876-5432", website: "https://beta.wixsite.com/home" }
    ).same,
    false
  );

  // Distinct independent shops with city prefix -> NOT falsely collapsed into "dashcam"!
  assert.equal(
    U.areSameBusiness(
      { name: "Toronto Dashcam", phone: "(416) 234-5678", website: "https://torontodashcam.ca" },
      { name: "Mississauga Dashcam", phone: "(905) 876-5432", website: "https://mississaugadashcam.ca" }
    ).same,
    false
  );
});
