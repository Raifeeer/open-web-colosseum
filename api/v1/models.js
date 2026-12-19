export const DEFAULT_MODEL = "deepseek-chat";

export const MODELS_PAYLOAD = {
  object: "list",
  data: [
    { id: "deepseek-chat", object: "model", created: 1735689600, owned_by: "deepseek" },
    { id: "deepseek-reasoner", object: "model", created: 1735689600, owned_by: "deepseek" },
  ],
};

export default function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  res.status(200).json(MODELS_PAYLOAD);
}
