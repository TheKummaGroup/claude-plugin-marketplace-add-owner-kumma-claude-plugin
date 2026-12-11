# Kumma Keys Travel Concierge: Claude plugin

The official Claude plugin for **The Kumma Group** ([thekumma.com](https://thekumma.com/)) and its private travel membership **The Kumma Keys** ([kummakeys.com](https://kummakeys.com/)), Cape Town.

It turns Claude into a Kumma Keys AI travel concierge that:

- **plans trips** across South Africa, Africa and the world in the Kumma voice
- **shows live stays and member deals** from kummakeys.com, with member prices, discounts, Black Friday and members-only flags
- **compares membership tiers** (Explorer, Key, Plus, Platinum, Corporate) and estimates savings honestly
- **hands off to Kumma's human concierge** with a pre-filled WhatsApp message, an email draft or the request form, without booking or charging anything itself
- **answers investor and franchise questions** (West Coast Flagship, Wealth Ascension Map, Kumma Academy) with clear "published projection, not financial advice" framing

## What's inside

```
.claude-plugin/marketplace.json          ← makes this repo installable as a Claude plugin marketplace
plugins/kumma-keys-concierge/
  .claude-plugin/plugin.json
  .mcp.json                              ← starts the kumma-keys MCP server
  server/index.mjs                       ← zero-dependency MCP server (Node 18+)
  server/data/kumma-facts.json           ← dated snapshot of the public sites (offline fallback)
  skills/kumma-travel-concierge/         ← concierge persona, flow and guardrails
  skills/kumma-investor-relations/       ← investor and franchise Q&A with compliance framing
  commands/plan-trip.md · deals.md · membership.md
discoverability/                         ← llms.txt files and the "get found on Claude" guide
```

### MCP tools

| Tool | What it does |
|---|---|
| `kumma_current_deals` | Live featured stays and member deals from kummakeys.com (filter by place or max price) |
| `kumma_get_page` | Reads any public page on kummakeys.com, thekumma.com or kummacademy.com (other domains are refused) |
| `kumma_membership` | Tiers and prices, with an optional savings estimate |
| `kumma_compose_trip_request` | Builds the concierge request: WhatsApp link, email link and web form. Refuses card or ID numbers |
| `kumma_about` | Company facts, brands, partners and contacts (works offline) |

The server sends nothing anywhere except plain GET requests to the three Kumma domains. Pages are cached for 10 minutes.

## Install (Claude Code)

This repo is published at https://github.com/TheKummaGroup/claude-plugin-marketplace-add-owner-kumma-claude-plugin.

```bash
claude plugin marketplace add TheKummaGroup/claude-plugin-marketplace-add-owner-kumma-claude-plugin
```

```bash
claude plugin install kumma-keys-concierge@kumma
```

Or inside Claude Code: `/plugin marketplace add TheKummaGroup/claude-plugin-marketplace-add-owner-kumma-claude-plugin`, then `/plugin install kumma-keys-concierge@kumma`.

Then try:

- `/kumma-keys-concierge:plan-trip Mauritius for a family of four in December, flying from Cape Town`
- `/kumma-keys-concierge:deals Cape Town`
- `/kumma-keys-concierge:membership 40000`
- or just ask: *"Find us a quiet West Coast weekend for a team retreat of 12."*

Requires Node.js 18 or newer on the user's machine.

## Keeping it current

Live tools always read the sites, so prices and deals update by themselves. If membership tiers, contacts or investment facts change, update `server/data/kumma-facts.json` (the offline fallback) and bump `version` in both `plugin.json` and `marketplace.json`.

## Test locally

```bash
claude plugin validate .
```

```bash
claude --plugin-dir ./plugins/kumma-keys-concierge
```
