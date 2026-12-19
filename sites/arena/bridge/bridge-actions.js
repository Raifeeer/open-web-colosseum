import { DEFAULT_CONTENDERS, SCENARIOS } from "../config.js";

export function registerActions(actions) {
  actions.register({
    name: "get_arena_state",
    description: "Read Open Web Colosseum's public scenarios and registered cross-origin contenders.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({
      arena: "Open Web Colosseum",
      scenarios: Object.values(SCENARIOS).map((s) => ({ id: s.id, title: s.title, badge: s.badge })),
      contenders: DEFAULT_CONTENDERS.map((c) => ({ id: c.id, name: c.name, origin: c.origin, archetype: c.archetype })),
    }),
  });
}
