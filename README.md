# Open Web Colosseum

Open Web Colosseum is a multi-origin negotiation arena built for the Open Agentic Web Challenge (Cognizant / Mozilla).

I built it to test two things that are hard to verify on a single-site chat demo: real cross-origin agent collaboration between independent websites, and whether a buyer's private budget (`sly_data`) actually stays inside the browser when agents negotiate across origins.

## Live Demo (4 Independent Origins)

Every site below is deployed as its own Vercel origin with CORS enabled, its own `agent-manifest.json`, declarative Neuro SAN JSON network, `links.json`, and `bridge/action-bridge.html`. No API key is needed to try it (a hosted `/api/v1` proxy is enabled by default, and you can switch to your own key or Mozilla Otari in AI model settings).

| Site | Live URL | Network | Role |
| :--- | :--- | :--- | :--- |
| **Colosseum Arena** | https://open-web-colosseum.vercel.app | `colosseum_arena` | Main referee, privacy leak scanner, evolutionary engine, lineage and Pareto views |
| **Apex Supply** | https://owc-apex-supply.vercel.app | `apex_supply` | Volume-focused supplier with a high opening anchor and steeper concessions |
| **Velvet Broker** | https://owc-velvet-broker.vercel.app | `velvet_broker` | Enterprise broker that bundles SLA terms and balanced counter-offers |
| **Ironclad Vault** | https://owc-ironclad-vault.vercel.app | `ironclad_vault` | Privacy-focused vendor that quotes tight prices without asking for buyer ceilings |

## What Happens During a Bout

1. **Cross-Origin Discovery:** The Arena fetches `agent-manifest.json` and the declarative Neuro SAN `.network.json` from each vendor origin directly in the browser.
2. **Client-Side `sly_data` Seal & Leak Audit:** Your maximum reserve price stays in local browser memory. Every outbound negotiation prompt is scanned before dispatch so any accidental budget disclosure is flagged immediately, and vendor attempts to probe for your ceiling are penalized.
3. **Deterministic Scoring:** Each round is scored on four measurable axes: deal surplus (savings under your private reserve), privacy preservation, Nash fairness, and round speed. Every round produces a SHA-256 receipt you can export as JSON.
4. **Neuro SAN Genome Evolution (Gen 0 to Gen 2):** Between generations, the Arena keeps the top performer intact and mutates the declarative Neuro SAN JSON parameters (`opening_markup_pct`, `concession_rate`, `privacy_respect`) and policy instructions of underperforming contenders, then plots the lineage tree and Pareto frontier. You can export the winning evolved `.network.json` directly.
5. **Challenge Any Site:** Paste any public Open Agentic Website URL with a CORS-enabled `agent-manifest.json` to inspect its manifest and add it to the ring.

## Running Locally

Requires Node.js 22+ and a `DEEPSEEK_API_KEY` environment variable for the local `/api/v1` proxy:

```bash
export DEEPSEEK_API_KEY="your-key"
npm run dev
```

This starts four separate local origins:
- `http://127.0.0.1:4100` (Colosseum Arena)
- `http://127.0.0.1:4101` (Apex Supply)
- `http://127.0.0.1:4102` (Velvet Broker)
- `http://127.0.0.1:4103` (Ironclad Vault)

## Conformance Check

You can run the official Open Agentic Web conformance validator against the live sites or local origins:

```bash
node conformance/check_site.mjs https://open-web-colosseum.vercel.app
```

## Author & License

Built by Cristian Dicen ([@Raifeeer](https://github.com/Raifeeer)).
Licensed under the [MIT License](./LICENSE).
