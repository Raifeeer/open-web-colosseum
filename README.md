# Open Web Colosseum

Open Web Colosseum is a multi-origin negotiation arena built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) (Cognizant / Mozilla).

Most agent demos run inside a single tab with a single backend. I built Open Web Colosseum to test two harder requirements of the Open Agentic Web in a real browser: **live cross-origin tool calls between independent websites**, and **client-side privacy enforcement** so a buyer's private reserve price (`sly_data`) never leaves the browser during multi-vendor negotiation.

## 60-Second Judge Walkthrough

1. Open the live Arena at **https://open-web-colosseum.vercel.app** (no API key required; a rate-limited hosted `/api/v1` proxy is enabled, or you can switch to your own key in memory / Mozilla Otari under *AI model settings*).
2. Click **Run 3-Generation Bout**. Nothing fires cross-origin yet — the **Per-Origin Consent Modal** opens first, listing the exact public RFP fields and the three vendor bridge origins.
3. Click **Approve Selected & Continue**. Across Generations 0 to 2, the Arena invokes `generate_quote` on each vendor's own origin over `/bridge/action-bridge.html` (`postMessage` + `MessagePort`).
4. Inspect the **Negotiation & Privacy Audit Log** and **Export Receipts**: every card shows the vendor's live origin, its catalog-backed `quote_id` (`APX-2026-*`, `VLV-2026-*`, `IRN-2026-*`), `SEALED_ZERO_LEAK`, and an honest `LIVE LLM` or `DETERMINISTIC FALLBACK` label.
5. Test **`sly_data` leak blocking**: enter an optional private email or internal code in the top-right vault box and try typing it into the Arena Referee Chat — the outbound leak guard blocks the request before `fetch()` ever runs.
6. Test **Challenge Any Agentic Site**: paste any public Open Agentic Website URL (for example, `https://deadline-desk-agent.pages.dev`), approve its origin in the consent modal, and watch the Arena fetch its manifest and probe its live cross-origin bridge without crashing or fabricating quotes.

![Open Web Colosseum — Live 3-Generation Federated Bout](docs/screenshots/01-arena-live-bout-winner.png)

## Live Production Origins (4 Independent Sites)

Each site is deployed as its own isolated Vercel origin with its own `agent-manifest.json`, declarative Neuro SAN `.network.json`, `links.json`, `bridge/action-bridge.html`, and strict CSP headers.

| Site | Live URL | Network | Role |
| :--- | :--- | :--- | :--- |
| **Colosseum Arena** | https://open-web-colosseum.vercel.app | `colosseum_arena` | Main referee, per-origin consent gate, blocking `sly_data` leak guard, evolutionary engine, lineage and Pareto views |
| **Apex Supply** | https://owc-apex-supply.vercel.app | `apex_supply` | High-volume supplier with a higher opening anchor and steeper concessions (`APX-2026-*`) |
| **Velvet Broker** | https://owc-velvet-broker.vercel.app | `velvet_broker` | Enterprise deal desk with SLA bundling and balanced counter-offers (`VLV-2026-*`) |
| **Ironclad Vault** | https://owc-ironclad-vault.vercel.app | `ironclad_vault` | Sealed-bid quoter that prices tightly without asking for buyer ceilings (`IRN-2026-*`) |

## How a Federated Bout Works

1. **Per-Origin Consent Gate:** Before any cross-origin request leaves the Arena, a modal lists each vendor origin and the exact public RFP fields. Unchecked origins are skipped; clicking **Revoke Consent** clears approvals immediately.
2. **Real Cross-Origin Action Bridges:** On every turn, the Arena connects to each approved vendor's `/bridge/action-bridge.html` and calls `generate_quote` on that vendor's origin. Prices, SKUs, delivery terms, and `quote_id` values come from the vendor's own live catalog code — never synthesized locally by the Arena.
3. **Honest Failure Isolation:** If a vendor origin is offline, times out, or fails its bridge handshake, that vendor is marked excluded with a visible error. If all vendors fail, the bout stops without declaring a winner, issuing receipts, or claiming zero leaks.
4. **Blocking `sly_data` Leak Guard:** Your private reserve ceiling, optional email, and internal account code stay in browser memory. Both the federated bout engine and the embedded Neuro SAN runtime chat pass outbound payloads through a blocking scanner (`OUTBOUND_LEAK_BLOCKED`) before any `fetch()` or bridge message is sent.
5. **Honest Receipts & Neuro SAN Evolution:** Every verified turn produces a SHA-256 receipt recording `vendor_origin`, `quote_id`, `execution_mode: "live_cross_origin_bridge"`, and `llm_mode` (`"live_llm"` only when the LLM returns valid JSON; `"deterministic_fallback"` otherwise). Between generations, the Arena keeps the top performer intact and applies bounded parameter evolution — mutating underperforming Neuro SAN JSON parameters (`opening_markup_pct`, `concession_rate`, `privacy_respect`) within fixed ranges. This is bounded parameter tuning across generations, not open-ended natural selection.
6. **Challenge Any Agentic Site:** Paste any public Open Agentic Web URL to approve its origin, inspect `agent-manifest.json`, and probe its `/bridge/action-bridge.html` catalog. Verified live against third-party registry site **Deadline Desk** (`https://deadline-desk-agent.pages.dev`): the Arena requested consent, connected to its bridge, discovered its 3 actions, and honestly reported that it does not expose `generate_quote` without fabricating a bid.

| Per-Origin Consent Modal | Live Third-Party Bridge Probe (`deadline-desk-agent.pages.dev`) |
| :---: | :---: |
| ![Per-Origin Consent Modal](docs/screenshots/02-per-origin-consent-modal.png) | ![Challenge Any Site Live Proof](docs/screenshots/04-challenge-third-party-live.png) |

| Apex Supply | Velvet Broker | Ironclad Vault |
| :---: | :---: | :---: |
| ![Apex Supply Live](docs/screenshots/03a-apex-supply-live.png) | ![Velvet Broker Live](docs/screenshots/03b-velvet-broker-live.png) | ![Ironclad Vault Live](docs/screenshots/03c-ironclad-vault-live.png) |

## Real-World Impact

Automated B2B procurement, cloud compute sourcing, and multi-vendor RFP comparison break down on the current web for two practical reasons:

- **Confidential buyer constraints leak easily:** If a buyer pastes their maximum budget, internal cost-center code, or executive contact into a vendor's chat widget, that data leaves the buyer's control.
- **Price comparison relies on brittle scrapers or centralized middlemen:** Vendors want to quote from their own live pricing rules and catalog logic, not hand static spreadsheets to a third party.

Open Web Colosseum shows a workable Open Agentic Web pattern for both sides:
- Buyers keep private constraints (`sly_data`) sealed inside the browser with a hard outbound block and explicit per-origin consent before any vendor is contacted.
- Independent vendors publish standard `agent-manifest.json` + `/bridge/action-bridge.html` endpoints and execute `generate_quote` on their own origins with verifiable `quote_id` receipts.
- Any new vendor site that implements the same open contract can be plugged into the ring by URL alone — no centralized marketplace API or custom backend integration required.

## Honesty, Threat Model & AI Disclosure

- **Simulated Demo Catalogs:** The three partner vendors (Apex Supply, Velvet Broker, Ironclad Vault) and the three procurement scenarios (8x H200 compute cluster, 50M-token API tier, zero-downtime migration) use simulated demo SKUs and pricing built for the hackathon. No real purchases, invoices, or external billing occur.
- **Live Security Threat Model:**
  - **Hardened LLM Proxy (`/api/v1/chat/completions` & `/api/v1/session`):** In production, requests with a missing or non-allowlisted `Origin` header are rejected with `403` (no `Access-Control-Allow-Origin` header) on both `/api/v1/chat/completions` and `/api/v1/session`; `/api/v1/models` is static read-only metadata ($0 upstream cost, still rejects non-allowlisted `Origin` with `403`). Every hosted chat completion requires a short-lived HMAC-SHA256 ephemeral session token (`X-OWC-Session`, 15-minute TTL, bound to `Origin` + hashed client IP, issued by `POST /api/v1/session` and kept in memory only). Client IPs are extracted via unspoofable Vercel edge headers (`x-vercel-forwarded-for` → `x-real-ip` → rightmost `x-forwarded-for`). Payloads use a strict field allowlist (no raw body spread; `functions`/`function_call`/`logprobs`/`n > 1` rejected; bounded `tools` <= 16 and bounded `stream: true` SSE passthrough allowed for the Neuro SAN runtime), `deepseek-reasoner` is blocked (`400`), caps enforce 24 KB body / 12 messages / 12,000 chars / 700 `max_tokens`, upstream calls time out at 18 s (`504`), and `402`/`500` errors are sanitized with a balance circuit-breaker alert. All 4 Vercel projects share the same Neon Postgres `owc_proxy_limits` table with a single 1× global daily cap (`global_req:<YYYYMMDD>` / `global_tok:<YYYYMMDD>`: 400 req/day and 300,000 tokens/day combined across all 4 origins, plus 12 req/min & 100 req/day per IP and 20 req/min per IP on `/api/v1/session`).
  - **Browser & XSS Defenses:** All external manifest metadata and LLM pitches are escaped before rendering; external URLs are scheme-validated; strict `Content-Security-Policy` (`script-src 'self'`) is set on all 4 origins; BYOK API keys stay in memory only (never written to `localStorage`).
  - **Isolated Production Bundles:** `scripts/stage-deploy.mjs` deploys only the site's static `public/` bundle and API route, so internal repository paths (`/sites`, `/tests`, `/server`, `/docs`, `/package.json`) return `404` in production.
- **AI Disclosure:** AI coding assistants were used to help draft code, tests, and documentation during development, with all architecture decisions, security reviews, and live verifications reviewed and approved by Cristian Dicen. The demo video narration is Cristian Dicen's own human voice (not AI-generated).

## Running Locally

Requires Node.js 22+ and a `DEEPSEEK_API_KEY` environment variable if you want live LLM pitches through the local `/api/v1` proxy:

```bash
npm ci
export DEEPSEEK_API_KEY="your-key"
npm run dev
```

This starts four separate local origins:
- `http://127.0.0.1:4100` (Colosseum Arena)
- `http://127.0.0.1:4101` (Apex Supply)
- `http://127.0.0.1:4102` (Velvet Broker)
- `http://127.0.0.1:4103` (Ironclad Vault)

## Automated Tests & Official Conformance

### Local & CI Test Suite

```bash
npm test
```

Runs **22 automated tests** across `tests/security.test.mjs` and `tests/federated-bout.test.mjs` (proxy allowlist, origin restrictions, Neon quota persistence, XSS/CSP checks, blocking `sly_data` leak guard on both bout and runtime chat, honest `live_llm` vs `deterministic_fallback` receipts, failure isolation, deploy route isolation, and a headless Chromium test driving the real `ActionBridgeClient` `postMessage` wire protocol across all 4 local origins). GitHub Actions CI (`.github/workflows/ci.yml`) runs the full suite on every push and pull request to `main`.

### Official Open Agentic Web Conformance Checker

Conformance is verified using the official checker scripts from [`cognizant-ai-labs/agentic-web`](https://github.com/cognizant-ai-labs/agentic-web) (`conformance/check_site.mjs` and `conformance/check_partner.mjs`):

```bash
git clone https://github.com/cognizant-ai-labs/agentic-web.git /tmp/agentic-web
node /tmp/agentic-web/conformance/check_site.mjs https://open-web-colosseum.vercel.app
node /tmp/agentic-web/conformance/check_site.mjs https://owc-apex-supply.vercel.app
node /tmp/agentic-web/conformance/check_site.mjs https://owc-velvet-broker.vercel.app
node /tmp/agentic-web/conformance/check_site.mjs https://owc-ironclad-vault.vercel.app
node /tmp/agentic-web/conformance/check_partner.mjs https://open-web-colosseum.vercel.app/colosseum_arena
```

All four live production origins pass `check_site.mjs` with **28 PASS, 0 WARN, 0 FAIL** and pass `check_partner.mjs` with **0 warnings**. Full verification history is logged in [`docs/AUDIT_LOG.md`](docs/AUDIT_LOG.md).

## Author & License

Built by Cristian Dicen ([@Raifeeer](https://github.com/Raifeeer)).  
Licensed under the [MIT License](./LICENSE).
