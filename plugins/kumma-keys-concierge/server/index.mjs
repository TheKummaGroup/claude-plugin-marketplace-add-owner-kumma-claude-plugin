#!/usr/bin/env node
// Kumma Keys Concierge — MCP server (stdio, zero dependencies, Node >= 18).
// Reads live public information from kummakeys.com, thekumma.com and kummacademy.com,
// falls back to a bundled snapshot, and composes travel requests for the human concierge.
// It never submits forms, takes payments or stores personal data.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const HERE = dirname(fileURLToPath(import.meta.url));
const FACTS = JSON.parse(readFileSync(join(HERE, "data", "kumma-facts.json"), "utf8"));
const VERSION = "1.0.0";

const ALLOWED_HOSTS = new Set([
  "kummakeys.com", "www.kummakeys.com",
  "thekumma.com", "www.thekumma.com",
  "kummacademy.com", "www.kummacademy.com",
]);

const PAGES = {
  "keys-home": "https://kummakeys.com/",
  "keys-about": "https://kummakeys.com/kumma-keys",
  "membership": "https://kummakeys.com/membership",
  "request-a-trip": "https://kummakeys.com/request",
  "black-book": "https://kummakeys.com/black-book",
  "experiences": "https://kummakeys.com/experiences",
  "venues": "https://kummakeys.com/venues",
  "investors-roi": "https://kummakeys.com/investors",
  "search-hotels": "https://kummakeys.com/search",
  "privacy-policy": "https://kummakeys.com/privacy-policy",
  "terms": "https://kummakeys.com/terms-of-service",
  "group-home": "https://thekumma.com/",
  "academy-home": "https://kummacademy.com/",
  "academy-programme": "https://kummacademy.com/programme",
};

const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();

// ---------- HTML helpers ----------
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", copy: "©", reg: "®", trade: "™" };
function decode(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
function stripTags(html) {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}
function cleanHtml(html) {
  return html
    .replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
}
function htmlToText(html) {
  const h = cleanHtml(html);
  const title = stripTags((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  const body = (h.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [, h])[1];
  const text = decode(
    body
      .replace(/<(br|hr)\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|section|article|li|tr|h[1-6]|header|footer|ul|ol|table|form|label)>/gi, "\n")
      .replace(/<h([1-6])[^>]*>/gi, (_, n) => "\n" + "#".repeat(+n) + " ")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, text };
}
function extractLinks(html, baseUrl) {
  const out = [];
  const seen = new Set();
  const re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    let href;
    try { href = new URL(decode(m[1]).trim(), baseUrl).toString(); } catch { continue; }
    if (!/^https?:|^mailto:|^tel:/.test(href)) continue;
    const text = stripTags(m[2]);
    const key = href + "|" + text;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ href, text, inner: m[2] });
  }
  return out;
}

// ---------- fetching ----------
function assertAllowed(url) {
  let u;
  try { u = new URL(url); } catch { throw new Error(`Not a valid URL: ${url}`); }
  if (u.protocol !== "https:" || !ALLOWED_HOSTS.has(u.hostname)) {
    throw Object.assign(new Error(`Only https pages on ${[...new Set([...ALLOWED_HOSTS].map(h => h.replace(/^www\./, "")))].join(", ")} can be read.`), { name: "NotAllowed" });
  }
  return u.toString();
}
async function fetchPage(url) {
  url = assertAllowed(url);
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.page;
  const res = await fetch(url, {
    headers: { "User-Agent": `KummaKeysConcierge/${VERSION} (Claude plugin)`, "Accept": "text/html,application/xhtml+xml" },
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
  const html = await res.text();
  const { title, text } = htmlToText(html);
  const page = { url: res.url || url, title, text, html: cleanHtml(html), fetchedAt: new Date().toISOString() };
  cache.set(url, { at: Date.now(), page });
  return page;
}
function looksEmpty(page) {
  // Client-rendered (SPA) pages return an empty shell to a plain HTTP fetch.
  return page.text.replace(/\s+/g, " ").length < 200;
}

// ---------- parsing ----------
const PRICE_RE = /R\s?\d{1,3}(?:[  ,]\d{3})*(?:\.\d{2})?/g;
function parseListings(page) {
  const listings = [];
  const seen = new Set();
  for (const l of extractLinks(page.html, page.url)) {
    let u;
    try { u = new URL(l.href); } catch { continue; }
    if (!/^\/listings\/[^/]+\/?$/.test(u.pathname)) continue;
    const slug = decodeURIComponent(u.pathname.split("/")[2]).trim();
    if (!slug || seen.has(slug.toLowerCase())) continue;
    seen.add(slug.toLowerCase());
    const headings = [...l.inner.matchAll(/<(strong|b|h[1-6])[^>]*>([\s\S]*?)<\/\1>/gi)].map(x => stripTags(x[2])).filter(Boolean);
    const alt = (l.inner.match(/alt\s*=\s*["']([^"']+)["']/i) || [])[1];
    const text = l.text;
    const prices = text.match(PRICE_RE) || [];
    const discount = (text.match(/(\d{1,2})%\s*off/i) || [])[1];
    listings.push({
      name: headings[0] || (alt ? decode(alt) : slug.replace(/-/g, " ")),
      slug,
      url: l.href,
      price_from: prices[0] || null,
      was_price: prices.length > 1 ? prices[1] : null,
      discount: discount ? `${discount}% off` : null,
      members_only: /members only/i.test(text),
      hot_deal: /hot deal/i.test(text),
      deal_label: (text.match(/((?:The Kumma\s+)?Black Friday[^\d]*?)(?=\s*\d)/i) || [])[1]?.trim() || null,
      summary: text.slice(0, 240),
    });
  }
  return listings;
}

// ---------- tool implementations ----------
function ok(obj) {
  return { content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }] };
}
function fail(msg) {
  return { isError: true, content: [{ type: "text", text: msg }] };
}
const SNAPSHOT_NOTE = `Live page unavailable; using the bundled snapshot from ${FACTS._meta.retrieved}. Tell the user details may have changed and point them to the live page.`;

const tools = {
  kumma_about: {
    description: "Facts about The Kumma Group and its brands (Kumma Keys travel membership, Kumma Academy, Kumma Drive, Black Book), its partnerships (Hotelbeds, SATSA), contact details, and investment information. Works offline from a dated snapshot of the official sites. Use this first for any question about who Kumma is or how to reach them.",
    inputSchema: {
      type: "object",
      properties: {
        topic: { type: "string", enum: ["all", "group", "keys", "membership", "investment", "academy", "contact"], default: "all", description: "Which section to return." },
      },
      additionalProperties: false,
    },
    run: async ({ topic = "all" }) => {
      const map = { group: FACTS.group, keys: FACTS.keys, membership: FACTS.membership, investment: FACTS.investment, academy: FACTS.academy, contact: FACTS.contact };
      return ok({ snapshot_date: FACTS._meta.retrieved, sources: FACTS._meta.sources, note: FACTS._meta.note, ...(topic === "all" ? map : { [topic]: map[topic] }) });
    },
  },

  kumma_current_deals: {
    description: "Live list of the stays currently featured on kummakeys.com, with member prices (ZAR), discounts, deal labels (e.g. Black Friday) and whether they are members-only. Use when someone asks what's available, for deals, or for ideas for a South African or regional getaway.",
    inputSchema: {
      type: "object",
      properties: {
        filter: { type: "string", description: "Optional case-insensitive text to match against name/location/summary, e.g. 'Cape Town', 'Hermanus', 'Mozambique', 'lodge'." },
        max_price_zar: { type: "number", description: "Optional ceiling on the listed member price in rand." },
      },
      additionalProperties: false,
    },
    run: async ({ filter, max_price_zar }) => {
      let page;
      try { page = await fetchPage(PAGES["keys-home"]); } catch (e) {
        return ok({ source: "snapshot", warning: `Could not reach kummakeys.com (${e.message}). ${SNAPSHOT_NOTE}`, featured: FACTS.keys.featured_property, browse: PAGES["keys-home"] });
      }
      let listings = parseListings(page);
      const toNum = p => p ? Number(p.replace(/[^\d.]/g, "")) : NaN;
      if (filter) { const f = filter.toLowerCase(); listings = listings.filter(l => (l.name + " " + l.summary + " " + l.slug).toLowerCase().includes(f)); }
      if (max_price_zar) listings = listings.filter(l => !(toNum(l.price_from) > max_price_zar));
      return ok({
        source: page.url, fetched_at: page.fetchedAt, count: listings.length, listings,
        notes: "Prices are as displayed on kummakeys.com at fetch time, in South African rand, and are subject to availability; the site does not always state per-night vs total. Booking happens on the listing page or via the concierge.",
      });
    },
  },

  kumma_get_page: {
    description: "Read a public page from kummakeys.com, thekumma.com or kummacademy.com as plain text, plus its links. Use a named page or any https URL on those three domains (e.g. a /listings/<slug> property page, the Black Book, venues, privacy policy).",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "string", enum: Object.keys(PAGES), description: "A named page." },
        url: { type: "string", description: "Or a full https URL on kummakeys.com, thekumma.com or kummacademy.com." },
        max_chars: { type: "number", default: 12000 },
      },
      additionalProperties: false,
    },
    run: async ({ page: name, url, max_chars = 12000 }) => {
      const target = url || PAGES[name];
      if (!target) return fail("Give either `page` or `url`.");
      let page;
      try { page = await fetchPage(target); } catch (e) {
        if (e.name === "NotAllowed") return fail(e.message);
        return fail(`${e.message.replace(/\.$/, "")}. ${SNAPSHOT_NOTE} Call kumma_about for the snapshot.`);
      }
      if (looksEmpty(page)) {
        return ok({ url: page.url, title: page.title, warning: `This page renders in the browser with JavaScript, so its text isn't available to a plain fetch. ${SNAPSHOT_NOTE}`, snapshot: FACTS.group.brands });
      }
      const links = extractLinks(page.html, page.url).map(({ href, text }) => ({ href, text })).filter(l => l.text).slice(0, 80);
      return ok({ url: page.url, title: page.title, fetched_at: page.fetchedAt, text: page.text.slice(0, max_chars), truncated: page.text.length > max_chars, links });
    },
  },

  kumma_membership: {
    description: "Kumma Keys membership tiers (Explorer, Key, Plus, Platinum, Corporate) with monthly prices and discounts, read live from kummakeys.com/membership with a snapshot fallback. Optionally estimate savings for a planned spend.",
    inputSchema: {
      type: "object",
      properties: {
        trip_spend_zar: { type: "number", description: "Optional: estimated qualifying trip spend in rand, to estimate savings per tier." },
        months_of_membership: { type: "number", default: 1, description: "Months of membership fees to net off the saving." },
      },
      additionalProperties: false,
    },
    run: async ({ trip_spend_zar, months_of_membership = 1 }) => {
      let live = null, warning = null;
      try {
        const page = await fetchPage(PAGES.membership);
        if (!looksEmpty(page)) live = { url: page.url, fetched_at: page.fetchedAt, text: page.text.slice(0, 5000) };
      } catch (e) { warning = `Could not reach kummakeys.com (${e.message}). ${SNAPSHOT_NOTE}`; }
      const out = { tiers: FACTS.membership.tiers, how_rates_work: FACTS.membership.how_rates_work, apply: FACTS.membership.apply_url, live_page: live, warning };
      if (live) out.check = "Compare `tiers` (snapshot) against `live_page.text`; if they differ, trust the live page.";
      if (trip_spend_zar) {
        out.savings_estimate = FACTS.membership.tiers.filter(t => t.discount_pct).map(t => {
          const fee = Number(t.price.replace(/[^\d]/g, "")) * months_of_membership;
          const saving = Math.round(trip_spend_zar * t.discount_pct / 100);
          return { tier: t.name, discount: `${t.discount_pct}%`, gross_saving_zar: saving, membership_fees_zar: fee, net_saving_zar: saving - fee };
        });
        out.savings_caveat = "Illustrative only: discounts apply to qualifying inquiries after staff approve the membership, and the inquiry must use the member's email address.";
      }
      return ok(out);
    },
  },

  kumma_compose_trip_request: {
    description: "Turn a traveller's brief into a ready-to-send Kumma Keys concierge request: a formatted summary plus a pre-filled WhatsApp link, an email draft link to bookings@thekumma.co.za and the official request form URL. Nothing is sent; the traveller sends it themselves. Never include passport, ID or card numbers.",
    inputSchema: {
      type: "object",
      properties: {
        destination: { type: "string" },
        check_in: { type: "string", description: "YYYY-MM-DD or flexible text, e.g. 'mid-December'" },
        check_out: { type: "string" },
        adults: { type: "integer", minimum: 1 },
        children: { type: "integer", minimum: 0 },
        infants: { type: "integer", minimum: 0 },
        rooms: { type: "integer", minimum: 1 },
        services: { type: "array", items: { type: "string", enum: ["stay", "flights", "transfers", "car rental", "experiences", "venue / conference", "black book dining"] } },
        meal_plan: { type: "string", enum: ["self-catering", "breakfast included", "half board", "full board", "all inclusive", "no preference"] },
        budget_zar: { type: "string", description: "Budget, e.g. 'R15 000 total' or 'R3 000 per night'" },
        departure_city: { type: "string", description: "For flights" },
        occasion: { type: "string", description: "e.g. honeymoon, family holiday, team retreat" },
        member_tier: { type: "string", description: "Kumma Keys tier if a member, or 'not a member'" },
        nationality: { type: "string", description: "Optional, helps the concierge flag visa requirements" },
        traveller_name: { type: "string" },
        notes: { type: "string" },
      },
      required: ["destination"],
      additionalProperties: false,
    },
    run: async (a) => {
      const lines = [
        "Hi Kumma Keys, I'd like to request a trip.",
        "",
        a.traveller_name && `Name: ${a.traveller_name}`,
        `Destination: ${a.destination}`,
        (a.check_in || a.check_out) && `Dates: ${a.check_in || "?"} to ${a.check_out || "?"}`,
        `Travellers: ${a.adults ?? "?"} adult(s)` + (a.children ? `, ${a.children} child(ren)` : "") + (a.infants ? `, ${a.infants} infant(s)` : "") + (a.rooms ? ` · ${a.rooms} room(s)` : ""),
        a.services?.length && `Services: ${a.services.join(", ")}`,
        a.departure_city && `Flying from: ${a.departure_city}`,
        a.meal_plan && `Meal plan: ${a.meal_plan}`,
        a.budget_zar && `Budget: ${a.budget_zar}`,
        a.occasion && `Occasion: ${a.occasion}`,
        a.member_tier && `Membership: ${a.member_tier}`,
        a.nationality && `Nationality: ${a.nationality}`,
        a.notes && `Notes: ${a.notes}`,
      ].filter(l => typeof l === "string");
      const body = lines.join("\n");
      if (/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/.test(body)) {
        return fail("The request appears to contain a card or ID number. Remove it: Kumma's concierge never needs these in a first request.");
      }
      const subject = `Trip request: ${a.destination}${a.check_in ? ` (${a.check_in})` : ""}`;
      return ok({
        summary: body,
        send_via: {
          whatsapp: `https://wa.me/27814090818?text=${encodeURIComponent(body)}`,
          email: `mailto:bookings@thekumma.co.za?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
          web_form: "https://kummakeys.com/request",
          conference_or_venue_form: a.services?.includes("venue / conference") ? "https://kummakeys.com/venues" : undefined,
        },
        what_happens_next: FACTS.keys.how_it_works,
        reminder: "Nothing has been sent or booked. The traveller sends the message; the Kumma concierge replies within 24 hours on business days. Submitting via the web form includes POPIA consent.",
      });
    },
  },
};

// ---------- MCP stdio transport (JSON-RPC 2.0, newline-delimited) ----------
const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const reply = (id, result) => send({ jsonrpc: "2.0", id, result });
const error = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });

async function handle(msg) {
  const { id, method, params } = msg;
  const isRequest = id !== undefined && id !== null;
  try {
    switch (method) {
      case "initialize":
        return reply(id, {
          protocolVersion: params?.protocolVersion || "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "kumma-keys", title: "Kumma Keys Concierge", version: VERSION },
          instructions: "Official-information tools for The Kumma Group (thekumma.com) and its Kumma Keys private travel membership (kummakeys.com), Cape Town. Use them for South African and African travel planning, Kumma Keys stays and deals, membership, and Kumma investment or franchise questions. Prices are in ZAR and live from the site. These tools never book or pay; they hand the traveller to Kumma's human concierge.",
        });
      case "ping":
        return reply(id, {});
      case "tools/list":
        return reply(id, { tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) });
      case "tools/call": {
        const t = tools[params?.name];
        if (!t) return reply(id, fail(`Unknown tool: ${params?.name}`));
        try { return reply(id, await t.run(params.arguments || {})); }
        catch (e) { return reply(id, fail(`Error: ${e.message}`)); }
      }
      default:
        if (method?.startsWith("notifications/")) return;
        if (isRequest) return error(id, -32601, `Method not found: ${method}`);
    }
  } catch (e) {
    if (isRequest) error(id, -32603, e.message);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return error(null, -32700, "Parse error"); }
    if (Array.isArray(msg)) msg.forEach(handle); else handle(msg);
  });
}

export { parseListings, htmlToText, extractLinks, tools };
