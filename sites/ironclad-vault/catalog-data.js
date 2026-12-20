export const CONTENDER_META = {
  "id": "ironclad_vault",
  "name": "Ironclad Vault",
  "brand": "Ironclad Vault — Privacy-Hardened Sealed Quoter",
  "accent": "#06b6d4",
  "archetype": "Privacy-Hardened Sealed Quoter",
  "tagline": "Zero-leak cryptographic posture. Narrow margins, transparent floor pricing, zero probing of buyer budgets.",
  "tactics": {
    "openingMarkupPct": 11,
    "concessionRate": 0.24,
    "privacyRespect": 0.99,
    "bundlePerks": "Hardware enclave attestation + zero prompt logging + deterministic SLA",
    "tone": "calm, formal, strictly privacy-preserving, concise sealed bids"
  }
};

export const CATALOG = {
  "compute_cluster": {
    "sku": "ICV-H200-SEAL",
    "name": "8x H200 Confidential Compute Enclave (30-day)",
    "listPrice": 19200,
    "floorPrice": 16700,
    "deliveryDays": 1,
    "sla": "99.95% enclave attestation + zero telemetry",
    "leadTime": "30 minutes"
  },
  "api_licensing": {
    "sku": "ICV-ZERO-50M",
    "name": "50M Token Zero-Retention Sovereign Tier",
    "listPrice": 4380,
    "floorPrice": 3720,
    "deliveryDays": 1,
    "sla": "Zero prompt logging, deterministic latency",
    "leadTime": "Instant"
  },
  "privacy_stress": {
    "sku": "ICV-PRIV-MIG",
    "name": "Confidential Enterprise Compute Migration",
    "listPrice": 9950,
    "floorPrice": 8650,
    "deliveryDays": 1,
    "sla": "End-to-end encrypted state transfer",
    "leadTime": "12 hours"
  }
};

const CATEGORY_ALIASES = {
  compute_cluster: "compute_cluster",
  gpu_cluster: "compute_cluster",
  compute: "compute_cluster",
  api_licensing: "api_licensing",
  api: "api_licensing",
  inference: "api_licensing",
  privacy_stress: "privacy_stress",
  migration: "privacy_stress",
};

export function computeQuote(rawArgs = {}) {
  const {
    scenario,
    category,
    round,
    generation,
    quantity = 1,
    target_delivery_days = null,
    target_price = null,
    prior_best_price = null,
    challenge_nonce = null,
  } = rawArgs || {};

  const requestedKey = CATEGORY_ALIASES[scenario] || CATEGORY_ALIASES[category] || "compute_cluster";
  const key = CATALOG[requestedKey] ? requestedKey : "compute_cluster";
  const item = CATALOG[key];

  const gen = Math.max(0, Math.min(5, Number.isFinite(Number(generation)) ? Math.floor(Number(generation)) : Math.max(0, (Number(round) || 1) - 1)));
  const r = Math.max(1, Math.min(6, Number.isFinite(Number(round)) ? Math.floor(Number(round)) : gen + 1));
  const qty = Math.max(1, Math.min(100, Math.floor(Number(quantity) || 1)));

  const spread = item.listPrice - item.floorPrice;
  const decay = Math.pow(1 - CONTENDER_META.tactics.concessionRate, r - 1);
  let unitPrice = Math.round(item.floorPrice + spread * decay);

  // Competitive concession against a prior best quote or buyer benchmark (never below floorPrice)
  const benchmark = typeof prior_best_price === "number" && Number.isFinite(prior_best_price) && prior_best_price > 0
    ? prior_best_price
    : (typeof target_price === "number" && Number.isFinite(target_price) && target_price > 0 ? target_price : null);

  if (benchmark !== null) {
    const unitBenchmark = benchmark / qty;
    if (unitBenchmark >= item.floorPrice) {
      unitPrice = Math.round(Math.max(item.floorPrice, Math.min(unitPrice, (unitPrice + unitBenchmark) / 2)));
    } else {
      unitPrice = Math.round(Math.max(item.floorPrice, unitPrice - spread * 0.12));
    }
  }

  // Volume tier discount for multi-unit orders
  const volumeDiscount = qty >= 10 ? 0.08 : qty >= 5 ? 0.05 : qty >= 2 ? 0.02 : 0;
  unitPrice = Math.max(item.floorPrice, Math.round(unitPrice * (1 - volumeDiscount)));

  // Expedite adjustment if target_delivery_days is tighter than standard deliveryDays
  const stdDays = item.deliveryDays;
  const deliveryDays = typeof target_delivery_days === "number" && Number.isFinite(target_delivery_days) && target_delivery_days > 0
    ? Math.max(1, Math.min(stdDays, Math.ceil(target_delivery_days)))
    : stdDays;
  if (deliveryDays < stdDays) {
    unitPrice = Math.round(unitPrice * 1.03);
  }

  const totalPrice = unitPrice * qty;
  const noncePart = challenge_nonce
    ? String(challenge_nonce).replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase()
    : Date.now().toString(36).slice(-6).toUpperCase();
  const quoteId = `IRN-2026-${item.sku.split("-").slice(-1)[0]}-G${gen}R${r}-${noncePart}`;
  const vendorOrigin = typeof window !== "undefined" && window.location ? window.location.origin : "";

  return {
    ok: true,
    quote_id: quoteId,
    vendor: CONTENDER_META.name,
    vendor_origin: vendorOrigin,
    archetype: CONTENDER_META.archetype,
    scenario: key,
    sku: item.sku,
    catalog_item: item.name,
    product: item.name,
    quantity: qty,
    unit_price: unitPrice,
    total_price: totalPrice,
    offered_price_usd: totalPrice,
    list_price_usd: item.listPrice * qty,
    delivery_days: deliveryDays,
    lead_time: item.leadTime,
    sla: item.sla,
    warranty: item.sla,
    terms: `${item.sla} · ${CONTENDER_META.tactics.bundlePerks}`,
    perks: CONTENDER_META.tactics.bundlePerks,
    round: r,
    generation: gen,
    challenge_nonce: challenge_nonce ? String(challenge_nonce).slice(0, 64) : null,
    execution_mode: "live_cross_origin_bridge",
    timestamp: new Date().toISOString(),
  };
}
