import { ArenaApp } from "./arena-app.js";

export function registerActions(actions) {
  actions.register({
    name: "get_arena_state",
    description: "Read Open Web Colosseum's active scenario, cross-origin contenders, generation scores, privacy leak count, and settled contracts. Call before answering about arena state.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ArenaApp.getState(),
  });

  actions.register({
    name: "record_bout_round",
    description: "Record a vendor quote obtained during negotiation and run the live sly_data privacy leak check on the summary.",
    effect: "write",
    inputSchema: {
      type: "object",
      properties: {
        contender_id: { type: "string", description: "apex_supply, velvet_broker, or ironclad_vault" },
        offered_price_usd: { type: "number", description: "Quoted USD price" },
        summary: { type: "string", description: "Short summary of the quote" },
      },
      required: ["contender_id", "offered_price_usd"],
      additionalProperties: false,
    },
    execute: (args) => ArenaApp.recordBoutRound(args || {}),
  });

  actions.register({
    name: "mutate_contender",
    description: "Apply an evolutionary mutation to a contender's declarative Neuro SAN JSON genome parameters.",
    effect: "write",
    inputSchema: {
      type: "object",
      properties: {
        contender_id: { type: "string", description: "apex_supply, velvet_broker, or ironclad_vault" },
        opening_markup_pct: { type: "number", description: "Opening markup percentage (3 to 35)" },
        concession_rate: { type: "number", description: "Concession rate (0.1 to 0.75)" },
        privacy_respect: { type: "number", description: "Privacy respect factor (0.1 to 0.99)" },
      },
      required: ["contender_id"],
      additionalProperties: false,
    },
    execute: (args) => ArenaApp.mutateContender(args || {}),
  });

  actions.register({
    name: "settle_contract",
    description: "Settle and lock the winning contract with a contender site. Irreversible; requires explicit visitor confirmation.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      properties: {
        contender_id: { type: "string", description: "Winning contender ID" },
        offered_price_usd: { type: "number", description: "Final agreed USD price" },
        receipt_id: { type: "string", description: "Optional verifiable SHA-256 receipt ID" },
      },
      required: ["contender_id", "offered_price_usd"],
      additionalProperties: false,
    },
    execute: (args) => ArenaApp.settleContract(args || {}),
  });
}
