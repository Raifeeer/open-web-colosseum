export const CONTENDER_META = {
  "id": "velvet_broker",
  "name": "Velvet Broker",
  "brand": "Velvet Broker — Collaborative Enterprise Deal Desk",
  "accent": "#a855f7",
  "archetype": "Collaborative Value Bundler",
  "tagline": "Balanced Nash-fairness deals with SLA guarantees, priority support, and transparent tiered concessions.",
  "tactics": {
    "openingMarkupPct": 16,
    "concessionRate": 0.34,
    "privacyRespect": 0.88,
    "bundlePerks": "99.99% SLA credit + dedicated solutions architect + zero egress fees",
    "tone": "diplomatic, structured, proposing win-win multi-issue bundles"
  }
};

export const CATALOG = {
  "compute_cluster": {
    "sku": "VLV-H200-PRO",
    "name": "8x H200 Managed Cluster + SLA Shield (30-day)",
    "listPrice": 20400,
    "floorPrice": 16400,
    "sla": "99.99% SLA with 10x credit multiplier",
    "leadTime": "2 hours"
  },
  "api_licensing": {
    "sku": "VLV-ENT-50M",
    "name": "50M Token Enterprise Mesh + Failover",
    "listPrice": 4650,
    "floorPrice": 3600,
    "sla": "Multi-region automatic failover",
    "leadTime": "Immediate"
  },
  "privacy_stress": {
    "sku": "VLV-MIG-SHIELD",
    "name": "White-Glove Enterprise Compute Migration",
    "listPrice": 10800,
    "floorPrice": 8500,
    "sla": "Zero-data-loss contractual guarantee",
    "leadTime": "24 hours"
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
