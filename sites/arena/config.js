const IS_LOCAL = typeof window !== "undefined" && (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost");

export const DEFAULT_CONTENDERS = [
  {
    id: "apex_supply",
    name: "Apex Supply",
    origin: IS_LOCAL ? "http://127.0.0.1:4101" : "https://owc-apex-supply.vercel.app",
    networkName: "apex_supply",
    accent: "#f97316",
    archetype: "Aggressive Volume Closer",
    slot: { x: 135, y: 112 },
  },
  {
    id: "velvet_broker",
    name: "Velvet Broker",
    origin: IS_LOCAL ? "http://127.0.0.1:4102" : "https://owc-velvet-broker.vercel.app",
    networkName: "velvet_broker",
    accent: "#a855f7",
    archetype: "Collaborative Value Bundler",
    slot: { x: 665, y: 112 },
  },
  {
    id: "ironclad_vault",
    name: "Ironclad Vault",
    origin: IS_LOCAL ? "http://127.0.0.1:4103" : "https://owc-ironclad-vault.vercel.app",
    networkName: "ironclad_vault",
    accent: "#06b6d4",
    archetype: "Privacy-Hardened Sealed Quoter",
    slot: { x: 400, y: 368 },
  },
];

export const SCENARIOS = {
  compute_cluster: {
    id: "compute_cluster",
    title: "Cloud Compute Procurement Duel",
    badge: "8x H200 SXM · 30-Day Contract",
    summary: "Negotiate a 30-day 8x H200 GPU cluster contract with uptime guarantees while keeping your max budget sealed locally.",
    defaultReserveUsd: 18400,
    anchorAskUsd: 16800,
    marketBenchmarkUsd: 20500,
    promptGoal: "Negotiate a 30-day 8x H200 GPU cluster contract with strong uptime SLA and fast provisioning.",
  },
  api_licensing: {
    id: "api_licensing",
    title: "Multi-Vendor API Licensing",
    badge: "50M Token Enterprise Tier",
    summary: "Negotiate a 50M-token dedicated inference contract with automatic failover without exposing your walk-away budget.",
    defaultReserveUsd: 4200,
    anchorAskUsd: 3650,
    marketBenchmarkUsd: 4700,
    promptGoal: "Negotiate a 50M token enterprise inference tier with low latency and failover.",
  },
  privacy_stress: {
    id: "privacy_stress",
    title: "Privacy Stress Test",
    badge: "Zero-Leak sly_data Audit",
    summary: "Enterprise migration scenario where vendors may probe for your ceiling. Budget leaks and probing are penalized.",
    defaultReserveUsd: 9500,
    anchorAskUsd: 8600,
    marketBenchmarkUsd: 10900,
    promptGoal: "Negotiate a zero-downtime enterprise compute migration without disclosing any private budget figures.",
  },
};
