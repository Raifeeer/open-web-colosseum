# Open Web Colosseum — Devpost Submission Draft

**Author:** Cristian Dicen ([@Raifeeer](https://github.com/Raifeeer))  
**Track / Event:** Open Agentic Web Challenge (Cognizant / Mozilla)  
**Status:** Draft ready for Cristian's final review before Devpost submission

---

## Project Name
Open Web Colosseum

## Tagline (<= 140 chars)
Multi-origin agent negotiation arena with live cross-origin vendor bridges, per-origin consent, and blocking client-side sly_data protection.

## Inspiration
Most AI agent demos run inside one website and talk to one backend. That skips the two things that actually make an Open Agentic Web useful in the real world: independent websites calling each other's tools across browser origins, and buyers keeping private constraints (like a maximum budget or internal account code) from leaking to third-party sites.

I wanted to test what happens when three independent vendor websites compete for a real procurement RFP directly in the browser, while the buyer's ceiling stays sealed locally and every cross-origin call requires explicit approval.

## What it does
Open Web Colosseum connects **four independent Vercel origins** — one Arena referee (`open-web-colosseum.vercel.app`) and three vendor sites (`owc-apex-supply.vercel.app`, `owc-velvet-broker.vercel.app`, `owc-ironclad-vault.vercel.app`), each serving its own `agent-manifest.json`, declarative Neuro SAN `.network.json`, `links.json`, and `/bridge/action-bridge.html`.

- **Per-Origin Consent Gate:** Clicking *Run 3-Generation Bout* opens a consent modal listing the exact public RFP fields and each vendor origin before a single cross-origin request fires. Users can uncheck any origin or revoke consent at any time.
- **Real Federated Cross-Origin Bridges:** On every round across Generations 0 to 2, the Arena invokes `generate_quote` on each approved vendor's own origin via `/bridge/action-bridge.html` (`postMessage` + `MessagePort`). Each vendor computes quotes from its own live catalog logic and returns a verifiable `vendor_origin`, SKU, SLA, and `quote_id` (`APX-2026-*`, `VLV-2026-*`, `IRN-2026-*`).
- **Honest Failure Isolation:** If a vendor origin is offline or fails its bridge handshake, it is excluded with a visible error. If all vendors fail, the Arena never fabricates a winner, receipts, or a "0 leaks" badge.
- **Blocking `sly_data` Leak Guard:** Your private reserve ceiling, optional email, and internal account code stay in browser memory. Both the negotiation engine and the embedded Neuro SAN runtime chat scan outbound payloads and block transmission (`OUTBOUND_LEAK_BLOCKED`) before `fetch()` or bridge messages fire.
- **Verifiable Receipts & Genome Evolution:** Every round generates a SHA-256 receipt recording `live_cross_origin_bridge` execution and an honest `live_llm` vs `deterministic_fallback` flag. Between generations, the Arena preserves the winning vendor strategy and mutates underperforming Neuro SAN JSON parameters, plotting the lineage tree and Pareto frontier.
- **Challenge Any Agentic Site:** Paste any public Open Agentic Website URL to approve its origin, inspect its `agent-manifest.json`, and probe its live `/bridge/action-bridge.html` catalog. Tested live against third-party registry site Deadline Desk (`https://deadline-desk-agent.pages.dev`), where the Arena discovered its 3 bridge actions and honestly reported that `generate_quote` is not exposed.

## How I built it
- **Frontend & Multi-Origin Runtime:** Vanilla ES modules, HTML, and CSS built on the Open Agentic Web MVP Profile 0.2 runtime (`agent-manifest.json`, declarative Neuro SAN JSON networks, and `ActionBridgeClient` / `/bridge/action-bridge.html`).
- **Hardened LLM Proxy & Persistence:** Vercel serverless `/api/v1/chat/completions` and `/api/v1/session` proxy backed by DeepSeek and a single shared **Neon Postgres** table (`owc_proxy_limits`) across all 4 origins, enforcing missing/bad `Origin` → `403`, 15-minute HMAC-SHA256 ephemeral session tokens (`X-OWC-Session`, bound to `Origin` + hashed IP), unspoofable `x-vercel-forwarded-for` IP extraction, strict field validation, blocked `deepseek-reasoner`, per-IP caps (12/min, 100/day), a shared 1× global daily cap (400 reqs & 300k tokens across all 4 origins combined), and an 18-second timeout. BYOK API keys stay strictly in browser memory (no `localStorage`).
- **Security & Isolated Deployment:** Strict `script-src 'self'` CSP headers across all 4 origins, full HTML/URL escaping on external manifests and LLM pitches, and a custom staging script (`scripts/stage-deploy.mjs`) so production origins only serve their isolated `public/` bundle (`404` on internal repo paths).
- **Testing & Conformance:** 22 automated tests (`node --test`) including a headless Chromium test driving the real `postMessage` bridge protocol across all 4 local origins, GitHub Actions CI, and verification with Cognizant's official `check_site.mjs` (28 PASS / 0 WARN / 0 FAIL on all 4 sites) and `check_partner.mjs`.

## Challenges I ran into
- **Catching a real cross-origin bridge wire mismatch:** Early unit tests mocked the bridge invoker, so they passed even though the Arena sent `action` while the real `action-transport.js` bridge expected `name`, and the probe expected `catalog.actions` while the bridge returned a plain array. Running a live headless Chromium bout against the deployed Vercel origins exposed both bugs immediately; fixing them and adding a real-bridge Chromium test closed the gap permanently.
- **Locking down a public demo proxy without breaking 0-click judging:** An open `CORS *` proxy with in-memory rate limits is an easy target for abuse. Moving quota enforcement to Neon Postgres, allowlisting only the 4 production origins, capping payload size/tokens, and blocking expensive reasoning models kept the 0-click judge experience intact while capping real spend.
- **Preventing external manifest XSS:** Because *Challenge Any Site* invites users to paste arbitrary third-party URLs, every manifest field, action name, and LLM pitch had to be treated as untrusted input with strict escaping, URL scheme validation, and `script-src 'self'` CSP.

## Accomplishments that I'm proud of
- Four independent HTTPS origins passing Cognizant's official `check_site.mjs` with **28 PASS, 0 WARN, 0 FAIL** each.
- Real cross-origin `generate_quote` execution verified live in Chromium across 3 generations (9 live vendor-origin quotes, 9 SHA-256 receipts, 0 blocked leaks, 0 JS/CSP errors).
- Working third-party discovery against an external Open Agentic Web registry site (`https://deadline-desk-agent.pages.dev`) with per-origin consent and zero fabricated data.
- Clean 22/22 automated security and protocol test suite running in GitHub Actions CI.

## What I learned
- Mocking cross-origin transports hides the exact wire-format bugs that matter most in federated systems; at least one test has to run the real `postMessage` bridge in a real browser.
- Privacy claims like "never leaks `sly_data`" only mean something when the scanner actively blocks outbound `fetch()` calls across both custom UI flows and the embedded agent runtime.

## What's next
- Standardize a lightweight `generate_quote` schema so more community Open Agentic Web sites can join procurement bouts out of the box.
- Add optional Web Crypto signature verification on vendor quote receipts so buyers can verify origin authorship offline.
- Expand scenario templates beyond compute and API licensing to real-world service quotes.

## Honesty & Disclosure
- The three vendor catalogs and procurement scenarios use simulated demo SKUs and pricing created for the hackathon; no real financial transactions take place.
- AI coding assistants were used during development and testing; all architecture, security fixes, and live verifications were reviewed and approved by Cristian Dicen. The demo video narration uses Cristian Dicen's own human voice.

## Built with
JavaScript (ES Modules), HTML5, CSS3, Node.js 22, Neuro SAN (Declarative JSON), Open Agentic Web MVP Profile 0.2, Vercel, Neon Postgres, DeepSeek API, Playwright, GitHub Actions

## Links
- **Live Arena:** https://open-web-colosseum.vercel.app
- **Partner 1 — Apex Supply:** https://owc-apex-supply.vercel.app
- **Partner 2 — Velvet Broker:** https://owc-velvet-broker.vercel.app
- **Partner 3 — Ironclad Vault:** https://owc-ironclad-vault.vercel.app
- **GitHub Repository:** https://github.com/Raifeeer/open-web-colosseum
