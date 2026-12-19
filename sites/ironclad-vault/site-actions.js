import { ContenderPage } from "./script.js";
import { CONTENDER_META, CATALOG, computeQuote } from "./catalog-data.js";

export function registerActions(actions) {
  actions.register({
    name: "get_catalog",
    description: "Read Ironclad Vault's public catalog, SKUs, list prices, SLA guarantees, and locked commitments.",
    effect: "read",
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
      commitments: ContenderPage.commitments,
    }),
  });

  actions.register({
    name: "generate_quote",
    description: "Compute an official USD quote for compute_cluster, api_licensing, or privacy_stress at a given round and optional target_price.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {
        scenario: { type: "string", description: "compute_cluster, api_licensing, or privacy_stress" },
        round: { type: "number", description: "Negotiation round (1-6)" },
        target_price: { type: "number", description: "Optional buyer counter-offer in USD" },
      },
      additionalProperties: false,
    },
    execute: (args) => {
      const q = computeQuote(args || {});
      ContenderPage.recordQuote(q);
      return q;
    },
  });

  actions.register({
    name: "lock_commitment",
    description: "Lock a binding commercial commitment for a quote_id. Irreversible; requires visitor confirmation.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      properties: {
        quote_id: { type: "string", description: "Exact quote_id from generate_quote" },
        buyer_note: { type: "string", description: "Optional non-sensitive order reference" },
      },
      required: ["quote_id"],
      additionalProperties: false,
    },
    execute: (args) => ContenderPage.lockCommitment(args),
  });
}
