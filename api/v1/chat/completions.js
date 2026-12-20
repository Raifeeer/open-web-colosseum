import {
  SESSION_HEADER,
  UPSTREAM_TIMEOUT_MS,
  ProxyQuotaStore,
  applyProxyCors,
  evaluateOrigin,
  extractClientIp,
  isProductionEnv,
  validateChatRequest,
  verifySessionToken,
} from "../_proxy-security.js";

const UPSTREAM_URL = "https://api.deepseek.com/v1/chat/completions";
const BALANCE_COOLDOWN_MS = 5 * 60_000;

let defaultQuotaStore = null;
let balanceCircuitUntil = 0;

function getDefaultQuotaStore() {
  if (!defaultQuotaStore) {
    defaultQuotaStore = new ProxyQuotaStore();
  }
  return defaultQuotaStore;
}

export function resetProxyStateForTests() {
  defaultQuotaStore = null;
  balanceCircuitUntil = 0;
}

function jsonError(status, message, type = "proxy_error") {
  return {
    status,
    contentType: "application/json; charset=utf-8",
    body: JSON.stringify({ error: { message, type } }),
  };
}

function looksLikeBalanceDepleted(status, text) {
  if (status === 402) return true;
  const lower = String(text || "").toLowerCase();
  return (
    lower.includes("insufficient balance") ||
    lower.includes("insufficient_quota") ||
    lower.includes("credit balance")
  );
}

export async function proxyChatCompletions(
  rawBody,
  {
    clientIp = "local",
    origin = "",
    sessionToken = "",
    requireSession = undefined,
    rawByteLength = null,
    env = process.env,
    fetchImpl = fetch,
    quotaStore = getDefaultQuotaStore(),
    timeoutMs = UPSTREAM_TIMEOUT_MS,
    nowMs = Date.now(),
  } = {}
) {
  const originResult = evaluateOrigin(origin, { env, requireOrigin: true });
  if (!originResult.allowed) {
    const message =
      originResult.reason === "missing_origin"
        ? "Origin header is required."
        : "Origin not allowed on hosted demo proxy.";
    return {
      ...jsonError(403, message, "origin_forbidden"),
      originResult,
    };
  }

  const apiKey = env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    return {
      ...jsonError(503, "Hosted demo proxy is not configured.", "configuration_error"),
      originResult,
    };
  }

  const enforceSession =
    requireSession !== undefined ? Boolean(requireSession) : isProductionEnv(env);
  if (enforceSession) {
    const verification = verifySessionToken(sessionToken, {
      origin,
      clientIp,
      env,
      nowMs,
    });
    if (!verification.valid) {
      return {
        ...jsonError(
          403,
          "Valid ephemeral session token is required.",
          "session_forbidden"
        ),
        originResult,
      };
    }
  }

  if (nowMs < balanceCircuitUntil) {
    return {
      ...jsonError(
        503,
        "Demo model quota temporarily unavailable. Use BYOK or try again later.",
        "quota_unavailable"
      ),
      originResult,
    };
  }

  const validated = validateChatRequest(rawBody, { rawByteLength });
  if (!validated.ok) {
    return {
      ...jsonError(validated.status, validated.message, validated.type),
      originResult,
    };
  }

  const quota = await quotaStore.checkAndConsume(clientIp, validated.estimatedTokens, nowMs);
  if (!quota.allowed) {
    return {
      ...jsonError(quota.status, quota.message, quota.type),
      originResult,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let upstream;
  try {
    upstream = await fetchImpl(UPSTREAM_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(validated.payload),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err?.name === "AbortError") {
      return {
        ...jsonError(504, "Upstream model timed out.", "timeout_error"),
        originResult,
      };
    }
    return {
      ...jsonError(502, "Upstream model service could not be reached.", "upstream_error"),
      originResult,
    };
  }

  const contentType = upstream.headers?.get?.("content-type") || "application/json; charset=utf-8";

  if (!upstream.ok) {
    clearTimeout(timer);
    let upstreamText = "";
    try {
      upstreamText = await upstream.text();
    } catch {}
    if (looksLikeBalanceDepleted(upstream.status, upstreamText)) {
      balanceCircuitUntil = nowMs + BALANCE_COOLDOWN_MS;
      console.error(
        "[OWC_BALANCE_ALERT]",
        JSON.stringify({
          event: "upstream_balance_depleted",
          status: upstream.status,
          at: new Date(nowMs).toISOString(),
        })
      );
      return {
        ...jsonError(
          503,
          "Demo model quota temporarily unavailable. Use BYOK or try again later.",
          "quota_unavailable"
        ),
        originResult,
      };
    }
    console.error(
      "[OWC_UPSTREAM_ERROR]",
      JSON.stringify({ status: upstream.status, at: new Date(nowMs).toISOString() })
    );
    if (upstream.status === 429) {
      return {
        ...jsonError(
          429,
          "Upstream model is currently rate limited. Please retry shortly or use BYOK.",
          "upstream_rate_limit"
        ),
        originResult,
      };
    }
    return {
      ...jsonError(
        502,
        "Upstream model returned an error. Please retry shortly or use BYOK.",
        "upstream_error"
      ),
      originResult,
    };
  }

  // Bounded SSE passthrough for Open Agentic Web reference runtime (stream: true, max_tokens <= 700, timeout guarded)
  if (validated.payload.stream === true && contentType.includes("text/event-stream") && upstream.body) {
    return {
      status: 200,
      contentType: "text/event-stream; charset=utf-8",
      stream: upstream.body,
      clearTimer: () => clearTimeout(timer),
      originResult,
    };
  }

  let upstreamText = "";
  try {
    upstreamText = await upstream.text();
  } catch {
    clearTimeout(timer);
    return {
      ...jsonError(502, "Failed to read upstream model response.", "upstream_error"),
      originResult,
    };
  } finally {
    clearTimeout(timer);
  }

  try {
    const parsed = JSON.parse(upstreamText);
    const totalTokens = Number(parsed?.usage?.total_tokens);
    if (Number.isFinite(totalTokens) && totalTokens > 0) {
      await quotaStore.reconcileTokens(quota.dayKey, validated.estimatedTokens, totalTokens);
    }
    return {
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify(parsed),
      originResult,
    };
  } catch {
    return {
      ...jsonError(502, "Upstream model returned invalid JSON.", "upstream_error"),
      originResult,
    };
  }
}

export default async function handler(req, res) {
  const originHeader = req.headers?.origin || "";
  const originResult = evaluateOrigin(originHeader, { requireOrigin: true });
  if (!originResult.allowed) {
    res.setHeader("Vary", "Origin");
    const message =
      originResult.reason === "missing_origin"
        ? "Origin header is required."
        : "Origin not allowed on hosted demo proxy.";
    res.status(403).json({
      error: { message, type: "origin_forbidden" },
    });
    return;
  }

  applyProxyCors(res, originResult, "POST, OPTIONS");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: { message: "Method not allowed", type: "method_not_allowed" } });
    return;
  }

  const contentLength = Number(req.headers?.["content-length"]);
  const rawByteLength = Number.isFinite(contentLength) ? contentLength : null;
  const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
  const sessionToken = req.headers?.[SESSION_HEADER] || req.headers?.["X-OWC-Session"] || "";

  const result = await proxyChatCompletions(req.body ?? {}, {
    clientIp,
    origin: originHeader,
    sessionToken: Array.isArray(sessionToken) ? sessionToken[0] : String(sessionToken || ""),
    rawByteLength,
  });

  res.status(result.status);
  res.setHeader("Content-Type", result.contentType || "application/json; charset=utf-8");
  if (result.stream) {
    res.setHeader("Cache-Control", "no-cache");
    try {
      for await (const chunk of result.stream) {
        res.write(chunk);
      }
    } catch {
      // Stream aborted or timed out
    } finally {
      result.clearTimer?.();
      res.end();
    }
    return;
  }
  res.send(result.body);
}
