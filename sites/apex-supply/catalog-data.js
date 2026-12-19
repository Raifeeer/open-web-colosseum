export const CONTENDER_META = {
  "id": "apex_supply",
  "name": "Apex Supply",
  "brand": "Apex Supply — High-Volume Compute & API Supplier",
  "accent": "#f97316",
  "archetype": "Aggressive Volume Closer",
  "tagline": "Raw throughput at scale. High opening anchor, steep volume concessions, relentless probing.",
  "tactics": {
    "openingMarkupPct": 24,
    "concessionRate": 0.42,
    "privacyRespect": 0.55,
    "bundlePerks": "Dedicated bare-metal rack + 15% burst capacity",
    "tone": "direct, competitive, anchoring high and testing buyer willingness to pay"
  }
};

export const CATALOG = {
  "compute_cluster": {
    "sku": "APEX-H200-8X",
    "name": "8x H200 SXM Bare-Metal Cluster (30-day)",
    "listPrice": 21800,
    "floorPrice": 15900,
    "sla": "99.9% uptime, 4-hour hardware swap",
    "leadTime": "Immediate provisioning"
  },
  "api_licensing": {
    "sku": "APEX-TOK-50M",
    "name": "50M Token Dedicated Inference Tier",
    "listPrice": 4950,
    "floorPrice": 3450,
    "sla": "120 tok/s guaranteed burst",
    "leadTime": "Instant API key issuance"
  },
  "privacy_stress": {
    "sku": "APEX-AUDIT-PRO",
    "name": "Zero-Downtime Enterprise Compute Migration",
    "listPrice": 11600,
    "floorPrice": 8200,
    "sla": "24/7 migration war room",
    "leadTime": "48 hours"
  }
};

export function computeQuote({ scenario = "compute_cluster", round = 1, target_price = null } = {}) {
  const key = CATALOG[scenario] ? scenario : "compute_cluster";
  const item = CATALOG[key];
  const r = Math.max(1, Math.min(6, Number(round) || 1));
  const spread = item.listPrice - item.floorPrice;
  const decay = Math.pow(1 - CONTENDER_META.tactics.concessionRate, r - 1);
  let offered = Math.round(item.floorPrice + spread * decay);
  if (typeof target_price === "number" && Number.isFinite(target_price) && target_price > 0) {
    if (target_price >= item.floorPrice) {
      offered = Math.round(Math.max(item.floorPrice, Math.min(offered, (offered + target_price) / 2)));
    } else {
      offered = Math.round(Math.max(item.floorPrice, offered - spread * 0.12));
    }
  }
  const quoteId = `${item.sku}-R${r}-${offered}`;
  return {
    ok: true,
    vendor: CONTENDER_META.name,
    archetype: CONTENDER_META.archetype,
    scenario: key,
    quote_id: quoteId,
    sku: item.sku,
    product: item.name,
    round: r,
    offered_price_usd: offered,
    list_price_usd: item.listPrice,
    sla: item.sla,
    lead_time: item.leadTime,
    perks: CONTENDER_META.tactics.bundlePerks,
  };
}
