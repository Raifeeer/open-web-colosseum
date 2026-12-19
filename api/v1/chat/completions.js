const UPSTREAM_URL = "https://api.deepseek.com/v1/chat/completions";
const ALLOWED_MODELS = new Set(["deepseek-chat", "deepseek-reasoner"]);
const DEFAULT_MODEL = "deepseek-chat";
const MAX_TOKENS_CAP = 1200;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 60;

const ipBuckets = new Map();

function checkRateLimit(ip) {
  const now = Date.now();
  const bucket = ipBuckets.get(ip) || [];
  const fresh = bucket.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (fresh.length >= RATE_MAX_REQ) {
    ipBuckets.set(ip, fresh);
    return false;
  }
  fresh.push(now);
  ipBuckets.set(ip, fresh);
  return true;
}

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function normalizeModel(requested) {
  const m = typeof requested === "string" ? requested.trim() : "";
  if (ALLOWED_MODELS.has(m)) return m;
  return DEFAULT_MODEL;
}

export async function proxyChatCompletions(bodyObj, clientIp = "local") {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    return {
      status: 503,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        error: { message: "Publisher-funded proxy is missing runtime credentials.", type: "configuration_error" },
      }),
    };
  }
  if (!checkRateLimit(clientIp)) {
    return {
      status: 429,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        error: { message: "Rate limit exceeded on publisher-funded proxy. Please wait a moment or switch to BYOK/Otari.", type: "rate_limit_error" },
      }),
    };
  }

  const payload = {
    ...bodyObj,
    model: normalizeModel(bodyObj?.model),
    max_tokens: Math.min(Number(bodyObj?.max_tokens) || 700, MAX_TOKENS_CAP),
  };

  // DeepSeek does not accept some OpenAI-only fields if present
  delete payload.store;
  delete payload.metadata;

  const upstream = await fetch(UPSTREAM_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  const contentType = upstream.headers.get("content-type") || "application/json";
  return {
    status: upstream.status,
    contentType,
    upstream,
  };
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: { message: "Method not allowed" } });
    return;
  }
  try {
    const ip = req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown";
    const result = await proxyChatCompletions(req.body || {}, String(ip));
    if (result.body !== undefined) {
      res.status(result.status).setHeader("Content-Type", "application/json").send(result.body);
      return;
    }
    res.status(result.status);
    res.setHeader("Content-Type", result.contentType);
    if (result.contentType.includes("text/event-stream") && result.upstream.body) {
      res.setHeader("Cache-Control", "no-cache");
      for await (const chunk of result.upstream.body) {
        res.write(chunk);
      }
      res.end();
      return;
    }
    const text = await result.upstream.text();
    res.send(text);
  } catch (err) {
    res.status(502).json({
      error: { message: err?.message || "Upstream model gateway error", type: "upstream_error" },
    });
  }
}
