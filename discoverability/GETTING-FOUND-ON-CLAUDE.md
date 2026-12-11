# Getting The Kumma Group found on Claude

The plugin in this repo is step one. Being *found* means showing up wherever people use Claude, so there are four channels, ordered by effort.

## 1. Publish the plugin (Claude Code users): days
1. ~~Push to GitHub~~ Done: https://github.com/TheKummaGroup/claude-plugin-marketplace-add-owner-kumma-claude-plugin
2. ~~Add an icon~~ Done: the Kumma Keys logo is at `plugins/kumma-keys-concierge/.claude-plugin/icon.png` (1024×1024). Brand files are in `/brand`.
3. Run `claude plugin validate . --profile directory` and fix anything it flags.
4. Submit the plugin to Anthropic's plugin directory (the validator output names the developer portal). Once it's listed, anyone can find it by searching "travel", "South Africa" or "Cape Town".
5. Share the one-line install everywhere: website footer, LinkedIn, member emails.

## 2. A hosted connector (claude.ai web, Desktop and mobile users): the big one
Most people use Claude in the app, not the terminal. To reach them, Kumma needs a **remote MCP server**: the same five tools as `server/index.mjs`, hosted at a URL such as `https://mcp.kummakeys.com`, which can then be submitted to Claude's **Connectors Directory**. Your software engineer can port `index.mjs` to a hosted MCP server (Streamable HTTP) on the existing Kumma Keys stack. Once it's hosted, it can also connect to the real booking engine: live availability search, member login (OAuth) and inquiry submission, instead of links.

## 3. Make the websites AI-readable: hours
AI assistants, Claude's web search included, read sites as plain HTML.
- **Publish `llms.txt`.** Upload [`thekumma.com-llms.txt`](thekumma.com-llms.txt) to `https://thekumma.com/llms.txt` and [`kummakeys.com-llms.txt`](kummakeys.com-llms.txt) to `https://kummakeys.com/llms.txt`.
- **Check thekumma.com renders without JavaScript.** It looks like a client-rendered app, which shows crawlers an empty page. Test it with `curl -s https://thekumma.com/ | grep -c "Kumma Group"`. If the result is 0, turn on pre-rendering or SSR, or at least add a `<noscript>` summary and meta description.
- **Add schema.org JSON-LD:** `TravelAgency` on kummakeys.com, `Organization` on thekumma.com, `Hotel`/`LodgingBusiness` with an `Offer` on each `/listings/*` page.
- **Add `sitemap.xml` and `robots.txt`.** Allow AI crawlers such as `ClaudeBot` and `Claude-SearchBot` if you want to be cited.

## 4. Small site fixes spotted while building this (as of 30 Nov 2026)
- The Instagram and Facebook icons on kummakeys.com link to the bare `instagram.com` / `facebook.com` homepages, not to Kumma's profiles.
- Two listing URLs end in a stray `%20`: `/listings/Kings-in-Cape-Hotel%20` and `/listings/Hermanus-Boutique-Guest-House%20`.
- "10 2nd Avenue Houghton Boutique Hotel" is shown with the location **Hermanus**. Houghton is in Johannesburg.
- The event banner reads "E-Gift **Gard**".
- The messaging pulls two ways: "a person, not a chatbot" sits alongside "AI-powered personalisation" and the "Kaya AI Chatbot". A line like *"AI that helps you plan, a person who books"* matches what this plugin does.
- Investment figures (61% appreciation, 12–18% projected ROI) appear without a risk disclaimer. A short note on the site protects Kumma, and AI assistants will repeat it.
