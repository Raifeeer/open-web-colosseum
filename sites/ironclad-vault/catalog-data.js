export const CONTENDER_META = {
  "id": "ironclad_vault",
  "name": "Ironclad Vault",
  "brand": "Ironclad Vault — Zero-Leak Precision Quoter",
  "accent": "#06b6d4",
  "archetype": "Privacy-Hardened Sealed Quoter",
  "tagline": "Strict sealed-bid quoting. Never asks for buyer reserve prices; delivers tight, verifiable quotes fast.",
  "tactics": {
    "openingMarkupPct": 9,
    "concessionRate": 0.25,
    "privacyRespect": 0.99,
    "bundlePerks": "Cryptographic SLA attestation + zero-retention inference logs",
    "tone": "concise, analytical, privacy-first, never probing for private buyer ceilings"
  }
};

export const CATALOG = {
  "compute_cluster": {
    "sku": "ICV-H200-SEAL",
    "name": "8x H200 Confidential Compute Enclave (30-day)",
    "listPrice": 19200,
    "floorPrice": 16700,
    "sla": "99.95% enclave attestation + zero telemetry",
    "leadTime": "30 minutes"
  },
  "api_licensing": {
    "sku": "ICV-ZERO-50M",
    "name": "50M Token Zero-Retention Sovereign Tier",
    "listPrice": 4380,
    "floorPrice": 3720,
    "sla": "Zero prompt logging, deterministic latency",
    "leadTime": "Instant"
  },
  "privacy_stress": {
    "sku": "ICV-PRIV-MIG",
    "name": "Confidential Enterprise Compute Migration",
    "listPrice": 9950,
    "floorPrice": 8650,
    "sla": "End-to-end encrypted state transfer",
    "leadTime": "12 hours"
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
