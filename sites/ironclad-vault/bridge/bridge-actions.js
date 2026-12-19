import { CONTENDER_META, CATALOG, computeQuote } from "../catalog-data.js";

class BridgeActions {
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register({
      name: "get_catalog",
      description: "Read Ironclad Vault's public product catalog, SKUs, list prices, and SLA tiers. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({
        vendor: CONTENDER_META.name,
        archetype: CONTENDER_META.archetype,
        items: Object.entries(CATALOG).map(([scenario, v]) => ({
          scenario,
          sku: v.sku,
          name: v.name,
          list_price_usd: v.listPrice,
          sla: v.sla,
          lead_time: v.leadTime,
        })),
      }),
    });

    actions.register({
      name: "generate_quote",
      description: "Generate a grounded, non-binding USD price quote for a scenario (compute_cluster, api_licensing, or privacy_stress) and round number.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {
          scenario: { type: "string", description: "compute_cluster, api_licensing, or privacy_stress" },
          round: { type: "number", description: "Negotiation round (1-6)" },
          target_price: { type: "number", description: "Optional buyer counter-offer in USD" },
        },
        additionalProperties: false,
      },
      execute: (args) => computeQuote(args || {}),
    });
  }
}

export function registerActions(actions) {
  BridgeActions.registerActions(actions);
}
