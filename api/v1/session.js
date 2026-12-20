import {
  ProxyQuotaStore,
  applyProxyCors,
  evaluateOrigin,
  extractClientIp,
  issueSessionToken,
} from "./_proxy-security.js";

const ALLOWED_FETCH_SITES = new Set(["same-origin", "same-site", "cross-site"]);

let defaultSessionQuotaStore = null;

function getDefaultSessionQuotaStore() {
  if (!defaultSessionQuotaStore) {
    defaultSessionQuotaStore = new ProxyQuotaStore();
  }
  return defaultSessionQuotaStore;
}

export function resetSessionStateForTests() {
  defaultSessionQuotaStore = null;
}

export async function handleSessionRequest({
  method = "POST",
  headers = {},
  remoteAddress = "local",
  env = process.env,
  quotaStore = getDefaultSessionQuotaStore(),
  nowMs = Date.now(),
} = {}) {
  const originHeader = headers?.origin || headers?.Origin || "";
  const originResult = evaluateOrigin(originHeader, { env, requireOrigin: true });
  if (!originResult.allowed) {
    const message =
      originResult.reason === "missing_origin"
        ? "Origin header is required."
        : "Origin not allowed on hosted demo proxy.";
    return {
      status: 403,
      originResult,
      body: { error: { message, type: "origin_forbidden" } },
    };
  }

  if (method === "OPTIONS") {
    return { status: 204, originResult, body: null };
  }

  if (method !== "POST") {
    return {
      status: 405,
      originResult,
      body: { error: { message: "Method not allowed", type: "method_not_allowed" } },
    };
  }

  const secFetchSite = String(headers?.["sec-fetch-site"] || headers?.["Sec-Fetch-Site"] || "")
    .trim()
    .toLowerCase();
  if (secFetchSite && !ALLOWED_FETCH_SITES.has(secFetchSite)) {
    return {
      status: 403,
      originResult,
      body: { error: { message: "Disallowed fetch site.", type: "origin_forbidden" } },
    };
  }

  const clientIp = extractClientIp(headers, remoteAddress);
  const limit = await quotaStore.checkSessionRateLimit(clientIp, nowMs);
  if (!limit.allowed) {
    return {
      status: limit.status,
      originResult,
      body: { error: { message: limit.message, type: limit.type } },
    };
  }

  const issued = issueSessionToken({
    origin: originHeader.trim(),
    clientIp,
    env,
    nowMs,
  });
  if (!issued.ok) {
    return {
      status: issued.status,
      originResult,
      body: { error: { message: issued.message, type: issued.type } },
    };
  }

  return {
    status: 200,
    originResult,
    body: {
      token: issued.token,
      expires_at: issued.expiresAt,
      ttl_ms: issued.ttlMs,
    },
  };
}

export default async function handler(req, res) {
  const result = await handleSessionRequest({
    method: req.method,
    headers: req.headers || {},
    remoteAddress: req.socket?.remoteAddress || "local",
  });

  if (!result.originResult.allowed) {
    res.setHeader("Vary", "Origin");
    res.setHeader("Cache-Control", "no-store");
    res.status(result.status).json(result.body);
    return;
  }

  applyProxyCors(res, result.originResult, "POST, OPTIONS");
  res.setHeader("Cache-Control", "no-store");

  if (result.status === 204) {
    res.status(204).end();
    return;
  }
  res.status(result.status).json(result.body);
}
