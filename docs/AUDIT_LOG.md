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
