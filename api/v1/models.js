import { ALLOWED_MODEL, applyProxyCors, evaluateOrigin } from "./_proxy-security.js";

export const DEFAULT_MODEL = ALLOWED_MODEL;

export const MODELS_PAYLOAD = {
  object: "list",
  data: [
    { id: ALLOWED_MODEL, object: "model", created: 1735689600, owned_by: "deepseek" },
  ],
};

// Static read-only metadata ($0 upstream cost).
// Browsers omit the Origin header on same-origin GET requests (used by runtime/ui.js),
// so requireOrigin is false here while non-allowlisted Origin headers are still rejected with 403.
export default function handler(req, res) {
  const originHeader = req.headers?.origin || "";
  const originResult = evaluateOrigin(originHeader, { requireOrigin: false });
  if (!originResult.allowed) {
    res.setHeader("Vary", "Origin");
    res.status(403).json({
      error: { message: "Origin not allowed on hosted demo proxy.", type: "origin_forbidden" },
    });
    return;
  }

  applyProxyCors(res, originResult, "GET, OPTIONS");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "GET") {
    res.status(405).json({ error: { message: "Method not allowed", type: "method_not_allowed" } });
    return;
  }
  res.status(200).json(MODELS_PAYLOAD);
}
