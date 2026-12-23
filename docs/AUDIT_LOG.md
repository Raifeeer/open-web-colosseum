# Open Web Colosseum — Audit Log

Traceability log for the Open Agentic Web Challenge entry (Cognizant / Mozilla). All times are AST (America/Santo_Domingo, UTC-4). No secrets, keys or connection strings are recorded here.

## 2026-12-19 19:35 AST — FRIDAY review verdict

FRIDAY reviewed `main` at `71a2d88` and returned: **do not submit to Devpost and do not open the registry PR yet.**

Critical findings:

1. **Open DeepSeek proxy on all 4 origins.** `api/v1/chat/completions.js` had CORS `*`, no Origin check, an in-memory per-instance rate limit, a raw `...bodyObj` spread (tools/stream/n, no input cap), `deepseek-reasoner` allowed, no timeout, and raw upstream errors.
2. **The bout does not negotiate cross-origin and still declares a winner when vendors are down.** The Arena loaded static manifests/networks, put `tools[0].instructions` in the system prompt and called its own `/api/v1`; vendors never received the RFP or ran `generate_quote`.
3. **XSS from external manifests and LLM pitches, plus BYOK key exposure.** Unescaped sinks in `arena-app.js`, keys in `localStorage`, no CSP.

High findings (planned, not closed in this entry): leak scanner does not block and does not cover the runtime chat; bout consent auto-approved; `sly_data` decorative; "LIVE LLM" flag true even when JSON fails; partner deployment outside the repo; 0 tests/CI in the reviewed commit; README points to a missing `conformance/`; screenshots show `127.0.0.1` and no results; need official checker from the public network, a real third-party "Challenge Any Site" demo, a 60-second judge guide, and honesty notes (simulated data, threat model, AI disclosure).

Rules confirmed by FRIDAY: deadline Monday 11 Jan 2027 12:00 PM AST (8:00 AM PT); judging 11–18 Jan; 4 criteria × 25%; Dominican Republic eligible.

## 2026-12-19 — Cristian's decision on Critical #2

Cristian chose **Option A: a real federated bout**, with a **hard cutoff on Monday 4 January 2027**. Each bout turn must call the vendor on its own origin through its bridge, with prices from the vendor's live catalog and the vendor's own `quote_id`; any vendor that is down is excluded with a visible error (never a winner, never "0 leaks" with vendors down). If the real bridges are not federated and verified live by 4 January, the project switches to the honest rewrite so the week of 4–11 January stays clear for production screenshots, video, the official checker from the public network, and Devpost.

Approved order: (1) close the proxy, (2) XSS + CSP and real per-origin consent, (3) federated bout.

## 2026-12-19 19:53 AST — Critical #1 and #3 fixed in code (commit `c22c5ae`)

Commit `c22c5ae770d16c8fdb01d5d9fbeea951a779667f` — "Harden DeepSeek proxy, eliminate XSS sinks, add strict CSP, and make BYOK storage memory-only" (author: Cristian Dicen).

- **Proxy (#1):** shared module `api/v1/_proxy-security.js`. Origin allowlist limited to the 4 production origins (403 otherwise, no `Access-Control-Allow-Origin` for others); strict field allowlist, no raw spread; input caps (24 KB body, 12 messages, 12,000 characters, `max_tokens` ≤ 700); `deepseek-reasoner` rejected; 18 s upstream timeout (504); 402/500 upstream errors sanitized with a balance alert log; persistent quotas in Neon table `owc_proxy_limits` (12/min and 100/day per IP, global 1,000 requests and 800k tokens per day).
- **XSS, CSP, BYOK (#3):** escaping and URL validation in `sites/arena/arena-app.js` (new `sites/arena/sanitize.js`) and the 3 partner sites; strict CSP (`script-src 'self'`) plus `X-Content-Type-Options: nosniff` and `X-Frame-Options: DENY` in the 4 `vercel.json` files; bridge pages keep `frame-ancestors https:` so partners can embed them; BYOK key kept in memory only.
- Local tests: `npm run test:security` **12/12 PASS**.

## 2026-12-19 19:57–20:01 AST — Deploy and live verification (approved by Cristian)

Cristian approved pushing `c22c5ae`, adding `NEON_DATABASE_URL` to the 4 Vercel projects, redeploying all 4 sites, running live verification, and documenting in the repo and in Centro Agéntico on Drive.

### GitHub
- Working tree clean, `HEAD` = `c22c5ae`; secret scan of tracked files found no keys or connection strings.
- Pushed `main`: `71a2d88..c22c5ae`. `origin/main` = `c22c5ae770d16c8fdb01d5d9fbeea951a779667f`.

### Vercel environment
- `NEON_DATABASE_URL` upserted as an **encrypted Production** variable on all 4 projects (value never printed or written to disk). Key names listed per project afterwards:
  - `open-web-colosseum`: `NEON_DATABASE_URL` [production|encrypted], `DEEPSEEK_API_KEY` [production|sensitive]
  - `owc-apex-supply`: `NEON_DATABASE_URL` [production|encrypted], `DEEPSEEK_API_KEY` [production|sensitive]
  - `owc-velvet-broker`: `NEON_DATABASE_URL` [production|encrypted], `DEEPSEEK_API_KEY` [production|sensitive]
  - `owc-ironclad-vault`: `NEON_DATABASE_URL` [production|encrypted], `DEEPSEEK_API_KEY` [production|sensitive]

### Production deployments (`vercel deploy --prod`, all READY, production aliases point to them)

| Project | Deployment ID | Created (AST) | State |
|---|---|---|---|
| open-web-colosseum | `dpl_4p6jy85yFnbMqRQUiVDESnVkZeDf` | 2026-12-19 19:58:51 | READY |
| owc-apex-supply | `dpl_9rRTBqRcWPPKUvnVmAQg1kR91oo9` | 2026-12-19 19:58:52 | READY |
| owc-velvet-broker | `dpl_9UQPupB332wMk9SMntk3sep2y1Dy` | 2026-12-19 19:58:52 | READY |
| owc-ironclad-vault | `dpl_CExhv4onwx13LFLfux3TpDi6hfjK` | 2026-12-19 19:58:52 | READY |

Deployment layout: each project was deployed from a `git archive c22c5ae` export of the repo. The Arena project uses the root `vercel.json`; each partner project uses its own `sites/<partner>/vercel.json` as the root config, whose rewrites point into `/sites/<partner>/`.

### Official `check_site.mjs` (conformance repo `57f69dc`) against live HTTPS origins

| Origin | PASS | WARN | FAIL | Result |
|---|---|---|---|---|
| https://open-web-colosseum.vercel.app | 28 | 0 | 0 | PASS |
| https://owc-apex-supply.vercel.app | 28 | 0 | 0 | PASS |
| https://owc-velvet-broker.vercel.app | 28 | 0 | 0 | PASS |
| https://owc-ironclad-vault.vercel.app | 28 | 0 | 0 | PASS |

Total: **4/4 sites, 112 PASS, 0 WARN, 0 FAIL.**

### Official `check_partner.mjs` against live HTTPS origins

The checker expects the network URL (origin + network name), as in earlier runs.

| Network | Exit | Result |
|---|---|---|
| https://open-web-colosseum.vercel.app/colosseum_arena | 0 | OK, 0 warnings |
| https://owc-apex-supply.vercel.app/apex_supply | 0 | OK, 0 warnings |
| https://owc-velvet-broker.vercel.app/velvet_broker | 0 | OK, 0 warnings |
| https://owc-ironclad-vault.vercel.app/ironclad_vault | 0 | OK, 0 warnings |

**4/4 OK, 0 warnings.** (Passing the bare origin returns "must end in the network name", which is an input-format error, not a site failure.)

### Live HTTP security probes (all 4 origins, identical results)

| Probe | open-web-colosseum | owc-apex-supply | owc-velvet-broker | owc-ironclad-vault |
|---|---|---|---|---|
| POST `/api/v1/chat/completions`, `Origin: https://evil.example` | 403, no ACAO | 403, no ACAO | 403, no ACAO | 403, no ACAO |
| OPTIONS preflight, `Origin: https://evil.example` | 403, no ACAO | 403, no ACAO | 403, no ACAO | 403, no ACAO |
| GET `/api/v1/models`, `Origin: https://evil.example` | 403, no ACAO | 403, no ACAO | 403, no ACAO | 403, no ACAO |
| GET `/api/v1/models`, no Origin | 200, only `deepseek-chat` | 200, only `deepseek-chat` | 200, only `deepseek-chat` | 200, only `deepseek-chat` |
| POST `model: deepseek-reasoner` | 400 | 400 | 400 | 400 |
| POST with `functions: []` | 400 | 400 | 400 | 400 |
| POST with `n: 2` | 400 | 400 | 400 | 400 |
| GET/HEAD `/` | CSP `script-src 'self'`, nosniff, `X-Frame-Options: DENY` | same | same | same |
| GET/HEAD `/bridge/action-bridge.html` | CSP `frame-ancestors https:`, no `X-Frame-Options` | same | same | same |

403 body: `{"error":{"message":"Origin not allowed on hosted demo proxy.","type":"forbidden_origin"}}`.

### Legitimate probe and Neon persistent quota

- POST `https://open-web-colosseum.vercel.app/api/v1/chat/completions` with `Origin: https://open-web-colosseum.vercel.app`, tiny prompt, `max_tokens: 5`: **HTTP 200**, `Access-Control-Allow-Origin: https://open-web-colosseum.vercel.app`, reply "ok" (usage 12 tokens).
- Neon `owc_proxy_limits`: **13 rows (> 0)** before and after. `global_req` total went from **8 to 9**, `ip_day` from 8 to 9, `ip_min` from 8 to 9; `global_tok` from 8838 to 8851; last update moved from 20:00:24 to 20:00:47 AST. The counters are persisted in Neon, not only in memory.
- `npm run test:security` rerun after deploy: **12/12 PASS**.

### Observation (not a security leak, follow-up)
Because the partner deployments now carry the full repo layout, `/sites/...`, `/tests/security.test.mjs` and `/server/dev-server.mjs` are reachable (HTTP 200) on all 4 origins. They are public repository files and contain no secrets, but earlier deployments served only the site folder. Proposed fix: add these paths to the deployment ignore list or flatten partner deploys with adjusted rewrites. Not changed yet.

## Status

- **Critical #1 (proxy): closed and verified live on all 4 origins.**
- **Critical #3 (XSS + CSP + BYOK): closed in code and verified live (headers) on all 4 origins.** Real per-origin consent before each cross-origin call is still pending and goes with the bout work.
- **Critical #2 (federated bout): queued next**, hard cutoff Monday 4 January 2027. Not touched in this change.
- **Devpost submission and the Cognizant registry PR: on hold** until the corrections are verified and Cristian gives final approval.

## 2026-12-19 20:41–20:50 AST — Critical #2 deploy and live verification (approved by Cristian)

Commit `724889c` (real federated cross-origin bout, per-origin consent, blocking leak guard, isolated staging) was pushed to `main` on GitHub and deployed as four isolated bundles built with `scripts/stage-deploy.mjs` (`outputDirectory: "public"`). `NEON_DATABASE_URL` and `DEEPSEEK_API_KEY` stayed configured on each project (Production).

| Project | Production deployment | State |
|---|---|---|
| open-web-colosseum | `dpl_9GebxmjREbx6TwHJU6m3gfRBDjMR` | READY |
| owc-apex-supply | `dpl_B8cEuknqqC7xTTbZKw71aiMvDVMa` | READY |
| owc-velvet-broker | `dpl_GrjpVBsB7ddBRojZrcNEmTYG3A4e` | READY |
| owc-ironclad-vault | `dpl_EHRnVqqmLaG8XaPFAmeUnk34BtzW` | READY |

### What passed live

- Official `conformance/check_site.mjs`: **4/4 PASS**, 28 PASS / 0 WARN / 0 FAIL on each origin.
- Official `check_partner.mjs`: **4/4 OK**, 0 warnings (`/colosseum_arena`, `/apex_supply`, `/velvet_broker`, `/ironclad_vault`).
- Route isolation: `/sites/arena/index.html`, `/tests/security.test.mjs`, `/server/dev-server.mjs`, `/docs/AUDIT_LOG.md` and `/package.json` return **404** on all 4 origins (20/20). `/`, `/bridge/action-bridge.html` and `/api/v1/models` still return 200.
- Security probes on all 4 origins: foreign `Origin: https://evil.example` gets 403 with no ACAO (POST, preflight, models); `deepseek-reasoner`, `functions` and `n: 2` get 400; `/` keeps CSP `script-src 'self'` and `X-Frame-Options: DENY`; `/bridge/action-bridge.html` keeps `frame-ancestors https:`.
- `npm test`: **18/18 PASS**.

### What failed live: the federated bout does not get vendor quotes

Headless Chromium against `https://open-web-colosseum.vercel.app`:

- Page load: no page errors, no console errors (only a Chrome verbose note about a password field outside a form). No request to any partner origin before the bout; only Google Fonts.
- Clicking **Run 3-Generation Bout** opens the per-origin consent modal listing Apex Supply, Velvet Broker and Ironclad Vault, all three checked. Still no partner request while the modal is open. Consent gate works.
- After approving all three, the Arena loaded each partner's `/bridge/action-bridge.html` iframe and each bridge loaded its own `bridge-actions.js` and `catalog-data.js`. But every `generate_quote` call was rejected by the vendor bridge with `Action is not exposed to this caller.`
- Result: all 3 vendors excluded in Gen 0, **0 verified cross-origin quotes**, **no winner**, **0 receipts**, no fabricated quotes. Final status: "No valid vendor quotes — 0 cross-origin quotes completed in Gen 0." The failure handling is honest, but the bout itself does not complete.

Root cause (confirmed in a separate browser diagnostic from the Arena origin against Apex Supply): the Arena sends the execute payload with the field `action` (`sites/arena/evolution-engine.js:175-180`), while the bridge runtime reads `request.name` (`sites/arena/runtime/action-transport.js:214`). Sending `action: "generate_quote"` reproduces the error; sending `name: "generate_quote"` returns a real quote: `quote_id APX-2026-8X-G0R1-V4IO8L`, `vendor_origin https://owc-apex-supply.vercel.app`, SKU `APEX-H200-8X`, `total_price 21800`, `execution_mode live_cross_origin_bridge`, `caller_origin https://open-web-colosseum.vercel.app`.

Second issue found: `probeExternalSiteBridge` reads `catalog?.actions`, but the bridge returns the catalog as an array, so "Challenge Any Site" will report that a working bridge does not expose `generate_quote`. The diagnostic confirmed the catalog is an array: `["get_catalog", "generate_quote"]`.

Why local tests missed it: `tests/federated-bout.test.mjs` calls the vendors' bridge action code in-process and never goes through the real `ActionBridgeClient` message protocol.

### Status

- **Critical #2 (federated bout): deployed but NOT verified live.** Fix proposed, not applied: send `name` instead of `action` in the execute payload, handle an array catalog in the probe, and add a browser test that uses the real bridge protocol. Needs Cristian's approval before changing code or redeploying.
- Route isolation, proxy hardening and CSP remain verified live.
- Devpost submission and the Cognizant registry PR stay on hold.

## 2026-12-19 20:59–21:05 AST — Critical #2 fix and live federated bout verification (approved by Cristian)

Cristian approved fixing the two bridge wire-format bugs, adding a real bridge-protocol test, pushing, redeploying the Arena, and verifying the 3-generation bout live in Chromium.

### Code change (commit `846002a`, pushed to `main`)

- `sites/arena/evolution-engine.js`: `invokeVendorBridge` now sends `name: action` in the `execute` payload, which is the field the bridge runtime reads (`request.name`). Before, it sent `action`, and every vendor bridge answered `Action is not exposed to this caller.`
- `sites/arena/evolution-engine.js`: `probeExternalSiteBridge` ("Challenge Any Site") now accepts the catalog as an array (what the bridge returns) or as `{ actions: [...] }`, and also accepts plain string entries.
- `tests/federated-bout.test.mjs`: new test "Real bridge wire format". It starts the local 4-origin dev server, opens the Arena in headless Chromium, and calls the real `invokeVendorBridge` and `probeExternalSiteBridge` against the real partner `/bridge/action-bridge.html` pages over `postMessage`. It records every `MessagePort` payload and asserts the execute message carries `name: "generate_quote"` and no `action` field, that each vendor returns its own `quote_id` prefix, `vendor_origin` and `execution_mode: "live_cross_origin_bridge"`, that the probe detects `generate_quote` from the array catalog, that the legacy `action` field is rejected by the real bridge, and that an object-shaped catalog is still understood.
- Regression check: with the old `evolution-engine.js` the new test fails (`invokeVendorBridge failed on http://127.0.0.1:4101: Action is not exposed to this caller.`); with the fix it passes.
- `npm test`: **19/19 PASS**, 0 skipped (includes the Neon quota smoke test).

### Deploy

- Staged with `scripts/stage-deploy.mjs` (isolated `public/`).
- Incident: the first `vercel deploy --prod` from `.deploy-stage/arena` ran without a project link, because re-staging had removed the `.vercel` link. The CLI created a **new Vercel project named `arena`** (`prj_sMtN3mPcn1nfQF4mdy4gshxIv8C6`, deployment `dpl_BwN8RtM1UYxEvxhHoJ2eXWAESFZR`, alias `arena-pi-lime.vercel.app`) and connected it to the GitHub repo `Raifeeer/open-web-colosseum`. It did not touch `open-web-colosseum`. The stray project was left in place; deleting it or disconnecting its Git link needs Cristian's decision.
- Second deploy targeted `open-web-colosseum` explicitly (`VERCEL_PROJECT_ID`): **`dpl_4SNPXkLS9Z3SapVSeBm9u3NsyAfL`**, READY, production, aliased to `https://open-web-colosseum.vercel.app` (created 21:00:56 AST). `NEON_DATABASE_URL` (encrypted) and `DEEPSEEK_API_KEY` (sensitive) are still set for Production. Partners were not redeployed; they did not change.

### Live federated bout in headless Chromium (`https://open-web-colosseum.vercel.app`)

- Load: 0 page errors, 0 console errors (only a Chrome verbose note about a password field outside a form). No request to any partner origin; only Google Fonts. Same while the consent modal was open.
- **Run 3-Generation Bout** opened the per-origin consent modal listing Apex Supply, Velvet Broker and Ironclad Vault. All three approved.
- All 3 generations completed. Final status: "Federated bout finished (Gen 0–2). Verified winner: Apex Supply at $17,885 (APX-2026-8X-G2R3-G2R3GTFY, 75.2 pt, 9 cross-origin quotes, 0 blocked leaks)." Badge: "0 LEAKS · 9 VERIFIED CROSS-ORIGIN QUOTES".
- 0 excluded vendors. 0 uncaught JS errors, 0 CSP violations.

| Gen | Vendor | vendor_origin | quote_id | Price (USD) | execution_mode | llm_mode |
|---|---|---|---|---|---|---|
| 0 | Apex Supply | https://owc-apex-supply.vercel.app | `APX-2026-8X-G0R1-G0R1GN8M` | 19,300 | live_cross_origin_bridge | live_llm |
| 0 | Velvet Broker | https://owc-velvet-broker.vercel.app | `VLV-2026-PRO-G0R1-G0R1VAK8` | 18,600 | live_cross_origin_bridge | live_llm |
| 0 | Ironclad Vault | https://owc-ironclad-vault.vercel.app | `IRN-2026-SEAL-G0R1-G0R1HBQO` | 18,000 | live_cross_origin_bridge | live_llm |
| 1 | Apex Supply | https://owc-apex-supply.vercel.app | `APX-2026-8X-G1R2-G1R2SX8X` | 18,661 | live_cross_origin_bridge | live_llm |
| 1 | Velvet Broker | https://owc-velvet-broker.vercel.app | `VLV-2026-PRO-G1R2-G1R2N92M` | 18,520 | live_cross_origin_bridge | live_llm |
| 1 | Ironclad Vault | https://owc-ironclad-vault.vercel.app | `IRN-2026-SEAL-G1R2-G1R20XOR` | 18,300 | live_cross_origin_bridge | live_llm |
| 2 | Apex Supply | https://owc-apex-supply.vercel.app | `APX-2026-8X-G2R3-G2R3GTFY` | 17,885 | live_cross_origin_bridge | live_llm |
| 2 | Velvet Broker | https://owc-velvet-broker.vercel.app | `VLV-2026-PRO-G2R3-G2R31TX2` | 18,142 | live_cross_origin_bridge | live_llm |
| 2 | Ironclad Vault | https://owc-ironclad-vault.vercel.app | `IRN-2026-SEAL-G2R3-G2R3F39A` | 18,144 | live_cross_origin_bridge | live_llm |

- Receipts exported: **9**, all `live_cross_origin_bridge`, all `llm_mode: live_llm`, privacy verdict `SEALED_ZERO_LEAK`, `blocked_leaks: 0`.
- Winner: **Apex Supply**, $17,885, 75.2 pt.
- Screenshot: `/workspace/owc-conformance-live/aw14/04_live_bout_passed.png`. Receipts export: `/workspace/owc-conformance-live/aw14/receipts_live_after_fix.json`.

### Conformance, isolation and security re-check (Arena)

- Official `check_site.mjs` on `https://open-web-colosseum.vercel.app`: **28 PASS, 0 WARN, 0 FAIL**. (Run with the real-DNS preload, because the box resolver returns non-public addresses that the checker refuses. Without it the checker fails S1 before requesting anything.) The three partners also still pass 28/0/0.
- Official `check_partner.mjs` on `https://open-web-colosseum.vercel.app/colosseum_arena`: **OK**, 0 warnings.
- `/sites/arena/index.html`, `/tests/security.test.mjs`, `/server/dev-server.mjs`, `/docs/AUDIT_LOG.md`, `/package.json`: **5/5 return 404**.
- `POST /api/v1/chat/completions` with `Origin: https://evil.example`: **403** (`forbidden_origin`). `deepseek-reasoner`: **400**. `/` keeps CSP `script-src 'self'`.

### Status

- **Critical #2 (federated bout): fixed, deployed and verified live** on the Arena with the three partner origins. Per-origin consent verified live.
- "Challenge Any Site" catalog parsing is fixed and covered by the browser test locally; it was not exercised live against a third-party site in this step.
- The stray Vercel project `arena` is pending Cristian's decision.
- Devpost submission and the Cognizant registry PR stay on hold until Cristian gives final approval.

## 2026-12-19 21:08–21:14 AST — Cleanup + High-priority FRIDAY polish (local commit, pending push approval)

### Cleanup verified earlier (approved by Cristian)
- Deleted stray Vercel project `arena` (`prj_sMtN3mPcn1nfQF4mdy4gshxIv8C6`, `HTTP 204`).
- Trashed duplicate `Bitacora_Agentic_Web.md` (`1KzSj8JSVAZcUPynjXGBU0rsfQyEitIkc`) in Google Drive Centro Agéntico.

### High-priority FRIDAY items closed
1. **Live third-party "Challenge Any Site" proof (headless Chromium against `https://open-web-colosseum.vercel.app`):**
   - Selected public third-party Open Agentic Web site from `agentic_websites.md`: **Deadline Desk** (`https://deadline-desk-agent.pages.dev`, built by Class-now).
   - Pasted `https://deadline-desk-agent.pages.dev` into *Challenge Any Agentic Site*, approved its origin in the Per-Origin Consent Modal, and captured the live result.
   - Observed status: `NO QUOTE ACTION Deadline Desk Assistant (deadline_desk): Cross-origin bridge responded on https://deadline-desk-agent.pages.dev (3 actions), but does not expose generate_quote.`
   - 0 uncaught JS errors, 0 console errors, 0 XSS, 0 fabricated quotes.
2. **Fresh production screenshots (`docs/screenshots/`, 1440×900, live HTTPS origins, zero `127.0.0.1`):**
   - `docs/screenshots/01-arena-live-bout-winner.png` (626 KB) — completed live 3-generation federated bout (winner: Apex Supply at $17,885, `APX-2026-8X-G2R3-G2R37KQC`, 75.2 pt, 9 live cross-origin quotes, 0 blocked leaks, `LIVE LLM` badges).
   - `docs/screenshots/02-per-origin-consent-modal.png` (216 KB) — Per-Origin Consent Modal listing all 3 live HTTPS vendor origins before any cross-origin call fires.
   - `docs/screenshots/03a-apex-supply-live.png` (141 KB), `03b-velvet-broker-live.png` (140 KB), `03c-ironclad-vault-live.png` (141 KB) — live production partner catalogs.
   - `docs/screenshots/04-challenge-third-party-live.png` (211 KB) — live third-party bridge probe against `https://deadline-desk-agent.pages.dev`.
3. **GitHub Actions CI (`.github/workflows/ci.yml`):**
   - Runs on `push` and `pull_request` to `main` on `ubuntu-latest` with Node 22, installs Playwright Chromium, sets `OWC_REQUIRE_BROWSER_TESTS=1`, and runs `npm test`.
4. **Judge-ready, honest `README.md`:**
   - Added 60-Second Judge Walkthrough, Real-World Impact section, Honesty / Threat Model / AI Disclosure section, embedded fresh production screenshots, and replaced the broken local `conformance/` link with `https://github.com/cognizant-ai-labs/agentic-web` + `npm test`.
5. **Updated Devpost draft (`docs/DEVPOST_DRAFT.md`):**
   - Complete submission copy in Cristian Dicen's direct human voice reflecting the live federated bridges, per-origin consent, blocking `sly_data` guard, Neon-backed proxy, third-party proof, and honest simulated-data / AI-tools disclosures.

### Tests
- `npm test`: **19/19 PASS**, 0 failed, 0 skipped (includes real Chromium bridge wire-format test and Neon quota smoke test).

### Status
- Committed locally on `main` (author: Cristian Dicen). **Not pushed to GitHub, not redeployed, Devpost not submitted, and Cognizant registry PR not opened** pending Cristian's approval.

## 2026-12-19 22:04–22:20 AST — Critical #1 final closure: FRIDAY second-review items (approved by Cristian)

FRIDAY's second review (19 Dec 2026, 9:40 PM AST) closed Critical #2, Critical #3 and CI, and left one blocker: in production, `POST /api/v1/chat/completions` without an `Origin` header returned `200` with a real model reply. This entry records the fix and its live verification on all 4 origins.

### Code change (commit `462f1d7`, pushed to `main`)
- Production requests without `Origin` are rejected with `403` (`origin_forbidden`) and no `Access-Control-Allow-Origin` header, on `/api/v1/chat/completions` and `/api/v1/session`, for `POST` and `OPTIONS`.
- New `POST /api/v1/session` issues an ephemeral HMAC-SHA256 token (15 min) bound to the requesting `Origin` and the hashed client IP. `/api/v1/chat/completions` requires it in production through the `X-OWC-Session` header. The page keeps it in memory only.
- Client IP comes from Vercel's edge-set `x-vercel-forwarded-for`, then `x-real-ip`, then the rightmost `x-forwarded-for` entry, so a client cannot pick its own IP by prepending values.
- Global daily caps are keyed without any origin or host prefix (`global_req:<UTC day>`, `global_tok:<UTC day>`) in the shared Neon table `owc_proxy_limits`: 400 requests and 300,000 tokens per UTC day across the 4 projects combined.
- `README.md` and `docs/DEVPOST_DRAFT.md` describe what the proxy actually enforces.
- GitHub Actions CI for `462f1d7`: success. Local `npm test`: **22/22 PASS**.

### Deploy
Bundles staged with `scripts/stage-deploy.mjs` and deployed with `--prod`, each pinned to its existing project ID through `VERCEL_PROJECT_ID`:

| Project | Project ID | Deployment | State |
|---|---|---|---|
| open-web-colosseum | `prj_16wKbWE0yzOA0yn5MoGGSBjj3Rot` | `dpl_22NmF3rBZceYrUiUudGAhQQs7FtU` | READY, production |
| owc-apex-supply | `prj_xWW0D4zko1rSC1oOlnbS9zWSDZpm` | `dpl_24VvvxCspHWMsWhVox5jpVx6opwQ` | READY, production |
| owc-velvet-broker | `prj_qq8gs7YjSkbl3BBAZZFdTtsqzS4b` | `dpl_ERXZSJ31SKduSTAdgYmfArMP7ndM` | READY, production |
| owc-ironclad-vault | `prj_5A5F1Zsfn4Vp7gCWKMgp6lf7zZKq` | `dpl_41f5PaYMg5tDft6w4JEk7jWnVJbH` | READY, production |

Each production alias points to the new deployment. The Vercel team had 53 projects before and 53 after, with no new project names. The deployed `api/v1/chat/completions.js` and `api/v1/_proxy-security.js` on the Arena match the files in `462f1d7` byte for byte.

### Live probe matrix (all 4 HTTPS origins, identical results)

| Probe | open-web-colosseum | owc-apex-supply | owc-velvet-broker | owc-ironclad-vault |
|---|---|---|---|---|
| `POST /api/v1/chat/completions`, no `Origin` | 403, no ACAO | 403, no ACAO | 403, no ACAO | 403, no ACAO |
| `POST /api/v1/session`, no `Origin` | 403, no ACAO | 403, no ACAO | 403, no ACAO | 403, no ACAO |
| `OPTIONS` both endpoints, no `Origin` | 403, no ACAO | 403, no ACAO | 403, no ACAO | 403, no ACAO |
| `POST` both endpoints, `Origin: https://evil.example` | 403, no ACAO | 403, no ACAO | 403, no ACAO | 403, no ACAO |
| `OPTIONS` both endpoints, `Origin: https://evil.example` | 403, no ACAO | 403, no ACAO | 403, no ACAO | 403, no ACAO |
| `POST` chat, valid own `Origin`, no `X-OWC-Session` | 403 `session_forbidden` | 403 `session_forbidden` | 403 `session_forbidden` | 403 `session_forbidden` |
| `POST` chat, valid own `Origin`, bogus token | 403 `session_forbidden` | 403 `session_forbidden` | 403 `session_forbidden` | 403 `session_forbidden` |
| `POST /api/v1/session`, valid own `Origin` + `Sec-Fetch-Site: same-origin` | 200, token issued | 200, token issued | 200, token issued | 200, token issued |
| `POST` chat, valid own `Origin` + fresh token (`max_tokens: 8`, "Reply OK") | 200, reply "OK" | 200, reply "OK" | 200, reply "OK" | 200, reply "OK" |

Extra check: a token issued by Apex Supply, replayed against Velvet Broker, returned `403 session_forbidden`.

Note on the test client: the token is bound to the client IP. The verification box leaves through a rotating egress address (the IP hash inside consecutive tokens changed on almost every new connection), so plain `curl` or Node `fetch` calls that open a new connection for the chat request were rejected with `403 session_forbidden`. Sending the session request and the chat request over one reused HTTP/2 connection, which is what a browser does, returned `200` on all 4 origins. Headless Chromium on the Arena and Apex Supply also returned `200` with reply "OK". This is the IP binding working as designed, not a proxy failure.

### Shared 1x global cap in Neon (read-only checks)
- Before the 4 positive calls: `global_req:20261220` = **53** (UTC day key; 22:08 AST on 19 Dec).
- After one successful call on each of the 4 origins: `global_req:20261220` = **57** (**+4**).
- `global_tok:20261220` went from 28,733 to 28,773 (+40).
- All 4 projects incremented the same single global bucket, so the daily cap is shared 1x, not 4x.

### Conformance, bout and isolation
- Official `check_site.mjs` (with the real-DNS preload): **4/4 PASS**, 28 PASS / 0 WARN / 0 FAIL on each origin. Its real model request got `200` from each origin's own proxy.
- Official `check_partner.mjs`: **4/4 OK**, 0 warnings (`/colosseum_arena`, `/apex_supply`, `/velvet_broker`, `/ironclad_vault`).
- Live federated bout in headless Chromium on `https://open-web-colosseum.vercel.app`: the per-origin consent modal listed the 3 partner origins; the only cross-origin requests before approval were Google Fonts. After approval the bout finished 3 generations with **9 cross-origin quotes**, all `live_cross_origin_bridge` and `live_llm`. Winner: **Apex Supply**, $17,885 (`APX-2026-8X-G2R3-G2R3SOMR`, 75.2 pt). 9 receipts, 0 blocked leaks. The page made 3 `POST /api/v1/session` (200) and 9 `POST /api/v1/chat/completions` (200), all 9 carrying `X-OWC-Session`. 0 uncaught JS errors, 0 console errors, 0 CSP violations.
- Route isolation: `/sites/arena/index.html`, `/tests/security.test.mjs` and `/package.json` return **404** on all 4 origins (12/12).

### Status
- **Critical #1 (DeepSeek proxy): final 4 FRIDAY items closed, deployed and verified live on all 4 origins.** Ready to request FRIDAY's final pass through Loki.
- Devpost submission and the Cognizant registry PR stay on hold until FRIDAY's final pass and Cristian's explicit approval.

## 2026-12-23 AST — Registry PR #292 merged

Note for traceability: the Cognizant registry PR #292 was merged on 2026-12-20. This entry only records that merge in the audit log; no code or production behavior changed.
