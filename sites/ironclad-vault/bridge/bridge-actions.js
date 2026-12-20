import { CONTENDER_META, CATALOG, computeQuote } from "../catalog-data.js";

class BridgeActions {
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register({
      name: "get_catalog",
      description: "Read Ironclad Vault's public product catalog, SKUs, list prices, delivery days, and SLA tiers. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({
        vendor: CONTENDER_META.name,
        vendor_origin: typeof window !== "undefined" && window.location ? window.location.origin : "",
        archetype: CONTENDER_META.archetype,
        items: Object.entries(CATALOG).map(([scenario, v]) => ({
          scenario,
          sku: v.sku,
          name: v.name,
          list_price_usd: v.listPrice,
          delivery_days: v.deliveryDays,
          sla: v.sla,
          lead_time: v.leadTime,
        })),
      }),
    });

    actions.register({
      name: "generate_quote",
      description: "Generate a grounded, catalog-backed, non-binding USD price quote on Ironclad Vault's own origin for a public RFP.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {
          scenario: { type: "string", description: "compute_cluster, api_licensing, or privacy_stress" },
          category: { type: "string", description: "Optional RFP category alias" },
          round: { type: "number", description: "Negotiation round (1-6)" },
          generation: { type: "number", description: "Evolution generation (0-5)" },
          quantity: { type: "number", description: "Requested unit quantity (1-100)" },
          target_delivery_days: { type: "number", description: "Optional target delivery days" },
          target_price: { type: "number", description: "Optional public buyer benchmark in USD" },
          prior_best_price: { type: "number", description: "Optional prior generation best public quote in USD" },
          challenge_nonce: { type: "string", description: "Optional per-round verification nonce" },
        },
        additionalProperties: false,
      },
      execute: (args, ctx) => {
        const quote = computeQuote(args || {});
        return {
          ...quote,
          vendor_origin: typeof window !== "undefined" && window.location ? window.location.origin : quote.vendor_origin,
          caller_origin: ctx?.callerOrigin || "",
          execution_mode: "live_cross_origin_bridge",
        };
      },
    });
  }
}

export function registerActions(actions) {
  BridgeActions.registerActions(actions);
}
