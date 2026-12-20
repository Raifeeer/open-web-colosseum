import crypto from "node:crypto";

export const PRODUCTION_ALLOWED_ORIGINS = [
  "https://open-web-colosseum.vercel.app",
  "https://owc-apex-supply.vercel.app",
  "https://owc-velvet-broker.vercel.app",
  "https://owc-ironclad-vault.vercel.app",
];

export const ALLOWED_MODEL = "deepseek-chat";
export const MAX_PAYLOAD_BYTES = 24 * 1024;
export const MAX_MESSAGES = 12;
export const MAX_MESSAGE_CHARS = 4000;
export const MAX_TOTAL_CHARS = 12000;
export const MAX_TOOLS = 16;
export const MIN_MAX_TOKENS = 1;
export const MAX_MAX_TOKENS = 700;
export const DEFAULT_MAX_TOKENS = 400;
export const UPSTREAM_TIMEOUT_MS = 18_000;

export const SESSION_HEADER = "x-owc-session";
export const SESSION_TTL_MS = 15 * 60_000;
export const DEFAULT_IP_PER_MIN = 12;
export const DEFAULT_IP_PER_DAY = 100;
export const DEFAULT_SESSION_IP_PER_MIN = 20;
export const DEFAULT_GLOBAL_DAILY_REQ_CAP = 400;
export const DEFAULT_GLOBAL_DAILY_TOKEN_CAP = 300_000;

const ALLOWED_ROLES = new Set(["system", "user", "assistant", "tool"]);
const TOOL_NAME_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const FORBIDDEN_FIELDS = [
  "functions",
  "function_call",
  "logprobs",
  "top_logprobs",
  "logit_bias",
  "parallel_tool_calls",
  "web_search_options",
];

const LOCAL_ORIGIN_RE = /^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/i;

export function isProductionEnv(env = process.env) {
  return env.VERCEL_ENV === "production" || env.NODE_ENV === "production";
}

export function getAllowedOrigins(env = process.env) {
  const extra = String(env.PROXY_ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set([...PRODUCTION_ALLOWED_ORIGINS, ...extra]);
}

export function evaluateOrigin(originHeader, { env = process.env, requireOrigin = true } = {}) {
  const raw = typeof originHeader === "string" ? originHeader.trim() : "";
  if (!raw) {
    if (isProductionEnv(env) && requireOrigin) {
      return {
        allowed: false,
        allowOriginHeader: null,
        isServerToServer: true,
        reason: "missing_origin",
      };
    }
    return {
      allowed: true,
      allowOriginHeader: null,
      isServerToServer: true,
      reason: "optional_origin",
    };
  }
  const allowlist = getAllowedOrigins(env);
  if (allowlist.has(raw)) {
    return {
      allowed: true,
      allowOriginHeader: raw,
      isServerToServer: false,
      reason: "allowlisted",
    };
  }
  if (!isProductionEnv(env) && LOCAL_ORIGIN_RE.test(raw)) {
    return {
      allowed: true,
      allowOriginHeader: raw,
      isServerToServer: false,
      reason: "local_dev",
    };
  }
  return {
    allowed: false,
    allowOriginHeader: null,
    isServerToServer: false,
    reason: "forbidden_origin",
  };
}

export function applyProxyCors(res, originResult, methods = "POST, OPTIONS") {
  res.setHeader("Vary", "Origin");
  if (originResult.allowOriginHeader) {
    res.setHeader("Access-Control-Allow-Origin", originResult.allowOriginHeader);
    res.setHeader("Access-Control-Allow-Methods", methods);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-OWC-Session");
  }
}

function readHeader(headers, name) {
  if (!headers || typeof headers !== "object") return "";
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      if (Array.isArray(v)) return v.map((x) => String(x || "").trim()).filter(Boolean).join(", ");
      return typeof v === "string" ? v.trim() : "";
    }
  }
  return "";
}

function rightmostIp(headerVal) {
  if (!headerVal) return "";
  const parts = String(headerVal)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : "";
}

/**
 * Unspoofable client IP extraction:
 * 1. Prefer Vercel's edge-set x-vercel-forwarded-for (cannot be forged by clients).
 * 2. Fall back to x-real-ip (edge-set single client IP).
 * 3. Fall back to the RIGHTMOST x-forwarded-for entry (proxy-appended, not client-prepended index 0).
 * 4. Fall back to socket remoteAddress.
 */
export function extractClientIp(headers = {}, remoteAddress = "local") {
  const vercelXff = rightmostIp(readHeader(headers, "x-vercel-forwarded-for"));
  if (vercelXff) return vercelXff;

  const realIp = rightmostIp(readHeader(headers, "x-real-ip"));
  if (realIp) return realIp;

  const xff = rightmostIp(readHeader(headers, "x-forwarded-for"));
  if (xff) return xff;

  return String(remoteAddress || "local").trim() || "local";
}

export function hashIp(ip) {
  return crypto.createHash("sha256").update(String(ip || "unknown")).digest("hex").slice(0, 16);
}

function deriveSessionKey(env = process.env) {
  const seed = String(env.PROXY_SESSION_SECRET || env.DEEPSEEK_API_KEY || "").trim();
  if (!seed) return null;
  return crypto.createHmac("sha256", seed).update("owc-proxy-session-v1").digest();
}

export function issueSessionToken({
  origin,
  clientIp,
  env = process.env,
  nowMs = Date.now(),
  ttlMs = SESSION_TTL_MS,
}) {
  const key = deriveSessionKey(env);
  if (!key) {
    return { ok: false, status: 503, type: "configuration_error", message: "Hosted demo proxy is not configured." };
  }
  const expiresAt = nowMs + ttlMs;
  const payload = {
    v: 1,
    o: String(origin || "").trim(),
    ip: hashIp(clientIp),
    exp: expiresAt,
    n: crypto.randomBytes(8).toString("hex"),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = crypto.createHmac("sha256", key).update(payloadB64).digest("base64url");
  return {
    ok: true,
    token: `${payloadB64}.${sigB64}`,
    expiresAt,
    ttlMs,
  };
}

export function verifySessionToken(
  token,
  { origin, clientIp, env = process.env, nowMs = Date.now() } = {}
) {
  const key = deriveSessionKey(env);
  if (!key) return { valid: false, reason: "unconfigured" };
  if (typeof token !== "string" || !token.trim()) {
    return { valid: false, reason: "missing_token" };
  }
  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: "malformed_token" };
  }
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto.createHmac("sha256", key).update(payloadB64).digest("base64url");
  const sigBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, reason: "invalid_signature" };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return { valid: false, reason: "invalid_payload" };
  }

  if (!payload || typeof payload !== "object" || payload.v !== 1) {
    return { valid: false, reason: "invalid_payload" };
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowMs) {
    return { valid: false, reason: "expired_token" };
  }
  if (payload.o !== String(origin || "").trim()) {
    return { valid: false, reason: "origin_mismatch" };
  }
  if (payload.ip !== hashIp(clientIp)) {
    return { valid: false, reason: "ip_mismatch" };
  }
  return { valid: true, payload };
}

function sanitizeTools(rawTools) {
  if (!Array.isArray(rawTools)) {
    return { ok: false, status: 400, message: "Field 'tools' must be an array." };
  }
  if (rawTools.length > MAX_TOOLS) {
    return { ok: false, status: 400, message: `Too many tools: maximum ${MAX_TOOLS} allowed.` };
  }
  const out = [];
  for (let i = 0; i < rawTools.length; i++) {
    const t = rawTools[i];
    if (!t || typeof t !== "object" || t.type !== "function" || !t.function || typeof t.function !== "object") {
      return { ok: false, status: 400, message: `Tool at index ${i} must be a valid function tool.` };
    }
    const name = typeof t.function.name === "string" ? t.function.name.trim() : "";
    if (!TOOL_NAME_RE.test(name)) {
      return { ok: false, status: 400, message: `Tool at index ${i} has an invalid name.` };
    }
    const description = typeof t.function.description === "string" ? t.function.description.slice(0, 600) : "";
    const params = t.function.parameters && typeof t.function.parameters === "object" && !Array.isArray(t.function.parameters)
      ? t.function.parameters
      : { type: "object", properties: {} };
    if (JSON.stringify(params).length > 2000) {
      return { ok: false, status: 413, message: `Tool '${name}' parameters schema exceeds size limit.` };
    }
    out.push({
      type: "function",
      function: { name, description, parameters: params },
    });
  }
  return { ok: true, tools: out };
}

export function validateChatRequest(rawBody, { rawByteLength = null } = {}) {
  if (rawByteLength !== null && rawByteLength > MAX_PAYLOAD_BYTES) {
    return {
      ok: false,
      status: 413,
      type: "payload_too_large",
      message: `Request payload exceeds ${MAX_PAYLOAD_BYTES} byte limit.`,
    };
  }

  let bodyObj = rawBody;
  if (typeof rawBody === "string") {
    if (Buffer.byteLength(rawBody, "utf8") > MAX_PAYLOAD_BYTES) {
      return {
        ok: false,
        status: 413,
        type: "payload_too_large",
        message: `Request payload exceeds ${MAX_PAYLOAD_BYTES} byte limit.`,
      };
    }
    try {
      bodyObj = JSON.parse(rawBody || "{}");
    } catch {
      return {
        ok: false,
        status: 400,
        type: "invalid_request_error",
        message: "Request body must be valid JSON.",
      };
    }
  }

  if (!bodyObj || typeof bodyObj !== "object" || Array.isArray(bodyObj)) {
    return {
      ok: false,
      status: 400,
      type: "invalid_request_error",
      message: "Request body must be a JSON object.",
    };
  }

  const serializedBytes = Buffer.byteLength(JSON.stringify(bodyObj), "utf8");
  if (serializedBytes > MAX_PAYLOAD_BYTES) {
    return {
      ok: false,
      status: 413,
      type: "payload_too_large",
      message: `Request payload exceeds ${MAX_PAYLOAD_BYTES} byte limit.`,
    };
  }

  if (bodyObj.stream !== undefined && typeof bodyObj.stream !== "boolean") {
    return {
      ok: false,
      status: 400,
      type: "invalid_request_error",
      message: "Parameter 'stream' must be a boolean.",
    };
  }

  if (bodyObj.n !== undefined && bodyObj.n !== 1) {
    return {
      ok: false,
      status: 400,
      type: "invalid_request_error",
      message: "Parameter 'n' must be 1 on the hosted demo proxy.",
    };
  }

  for (const field of FORBIDDEN_FIELDS) {
    if (bodyObj[field] !== undefined && bodyObj[field] !== null) {
      return {
        ok: false,
        status: 400,
        type: "invalid_request_error",
        message: `Parameter '${field}' is not allowed on the hosted demo proxy.`,
      };
    }
  }

  const requestedModel = bodyObj.model === undefined ? ALLOWED_MODEL : String(bodyObj.model).trim();
  if (requestedModel !== ALLOWED_MODEL) {
    return {
      ok: false,
      status: 400,
      type: "invalid_request_error",
      message: `Model '${requestedModel}' is not permitted. Only '${ALLOWED_MODEL}' is allowed.`,
    };
  }

  if (!Array.isArray(bodyObj.messages) || bodyObj.messages.length === 0) {
    return {
      ok: false,
      status: 400,
      type: "invalid_request_error",
      message: "Field 'messages' must be a non-empty array.",
    };
  }

  if (bodyObj.messages.length > MAX_MESSAGES) {
    return {
      ok: false,
      status: 400,
      type: "invalid_request_error",
      message: `Too many messages: maximum ${MAX_MESSAGES} allowed.`,
    };
  }

  const sanitizedMessages = [];
  let totalChars = 0;
  for (let i = 0; i < bodyObj.messages.length; i++) {
    const msg = bodyObj.messages[i];
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
      return {
        ok: false,
        status: 400,
        type: "invalid_request_error",
        message: `Message at index ${i} must be an object.`,
      };
    }
    const role = typeof msg.role === "string" ? msg.role.trim() : "";
    if (!ALLOWED_ROLES.has(role)) {
      return {
        ok: false,
        status: 400,
        type: "invalid_request_error",
        message: `Message at index ${i} has an unsupported role.`,
      };
    }
    const allowNullContent = role === "assistant" && Array.isArray(msg.tool_calls);
    if (typeof msg.content !== "string" && !(allowNullContent && msg.content === null)) {
      return {
        ok: false,
        status: 400,
        type: "invalid_request_error",
        message: `Message at index ${i} must have string content.`,
      };
    }
    const contentText = typeof msg.content === "string" ? msg.content : "";
    if (contentText.length > MAX_MESSAGE_CHARS) {
      return {
        ok: false,
        status: 413,
        type: "payload_too_large",
        message: `Message at index ${i} exceeds ${MAX_MESSAGE_CHARS} character limit.`,
      };
    }
    totalChars += contentText.length;
    if (totalChars > MAX_TOTAL_CHARS) {
      return {
        ok: false,
        status: 413,
        type: "payload_too_large",
        message: `Total message length exceeds ${MAX_TOTAL_CHARS} character limit.`,
      };
    }

    const cleanMsg = { role, content: msg.content === null ? null : contentText };
    if (role === "tool") {
      if (typeof msg.tool_call_id !== "string" || !msg.tool_call_id.trim() || msg.tool_call_id.length > 128) {
        return {
          ok: false,
          status: 400,
          type: "invalid_request_error",
          message: `Tool message at index ${i} requires a valid tool_call_id.`,
        };
      }
      cleanMsg.tool_call_id = msg.tool_call_id.trim();
    }
    if (role === "assistant" && Array.isArray(msg.tool_calls)) {
      if (msg.tool_calls.length > MAX_TOOLS) {
        return {
          ok: false,
          status: 400,
          type: "invalid_request_error",
          message: `Assistant message at index ${i} has too many tool_calls.`,
        };
      }
      const cleanCalls = [];
      for (const tc of msg.tool_calls) {
        if (
          !tc ||
          typeof tc !== "object" ||
          typeof tc.id !== "string" ||
          tc.type !== "function" ||
          !tc.function ||
          typeof tc.function.name !== "string" ||
          typeof tc.function.arguments !== "string"
        ) {
          return {
            ok: false,
            status: 400,
            type: "invalid_request_error",
            message: `Invalid tool_call entry in message at index ${i}.`,
          };
        }
        cleanCalls.push({
          id: tc.id.slice(0, 128),
          type: "function",
          function: {
            name: tc.function.name.slice(0, 80),
            arguments: tc.function.arguments.slice(0, 2000),
          },
        });
      }
      cleanMsg.tool_calls = cleanCalls;
    }
    sanitizedMessages.push(cleanMsg);
  }

  let maxTokens = DEFAULT_MAX_TOKENS;
  if (bodyObj.max_tokens !== undefined && bodyObj.max_tokens !== null) {
    const n = Number(bodyObj.max_tokens);
    if (!Number.isFinite(n)) {
      return {
        ok: false,
        status: 400,
        type: "invalid_request_error",
        message: "Parameter 'max_tokens' must be a finite number.",
      };
    }
    maxTokens = Math.min(MAX_MAX_TOKENS, Math.max(MIN_MAX_TOKENS, Math.floor(n)));
  }

  const payload = {
    model: ALLOWED_MODEL,
    messages: sanitizedMessages,
    max_tokens: maxTokens,
  };

  if (bodyObj.stream === true) {
    payload.stream = true;
  }

  if (bodyObj.temperature !== undefined && bodyObj.temperature !== null) {
    const t = Number(bodyObj.temperature);
    if (!Number.isFinite(t)) {
      return {
        ok: false,
        status: 400,
        type: "invalid_request_error",
        message: "Parameter 'temperature' must be a finite number.",
      };
    }
    payload.temperature = Math.min(1.2, Math.max(0, t));
  }

  if (bodyObj.response_format !== undefined && bodyObj.response_format !== null) {
    const rf = bodyObj.response_format;
    if (
      typeof rf !== "object" ||
      Array.isArray(rf) ||
      (rf.type !== "json_object" && rf.type !== "text")
    ) {
      return {
        ok: false,
        status: 400,
        type: "invalid_request_error",
        message: "Parameter 'response_format' only supports { type: 'json_object' } or { type: 'text' }.",
      };
    }
    payload.response_format = { type: rf.type };
  }

  if (bodyObj.tools !== undefined && bodyObj.tools !== null) {
    const sanitizedTools = sanitizeTools(bodyObj.tools);
    if (!sanitizedTools.ok) {
      return {
        ok: false,
        status: sanitizedTools.status,
        type: sanitizedTools.status === 413 ? "payload_too_large" : "invalid_request_error",
        message: sanitizedTools.message,
      };
    }
    if (sanitizedTools.tools.length > 0) {
      payload.tools = sanitizedTools.tools;
    }
  }

  if (bodyObj.tool_choice !== undefined && bodyObj.tool_choice !== null) {
    if (bodyObj.tool_choice !== "auto" && bodyObj.tool_choice !== "none") {
      return {
        ok: false,
        status: 400,
        type: "invalid_request_error",
        message: "Parameter 'tool_choice' only supports 'auto' or 'none'.",
      };
    }
    payload.tool_choice = bodyObj.tool_choice;
  }

  const estimatedTokens = Math.ceil(totalChars / 4) + maxTokens;
  return { ok: true, payload, totalChars, estimatedTokens };
}

function getTimeBuckets(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return {
    dayKey: `${yyyy}${mm}${dd}`,
    minKey: `${yyyy}${mm}${dd}${hh}${mi}`,
  };
}

/**
 * Shared 1x global daily quota keys (NO origin/host prefix).
 * All 4 Vercel projects share the same NEON_DATABASE_URL and owc_proxy_limits table,
 * so every origin decrements the exact same global daily request & token budget.
 */
export function getGlobalBucketKeys(nowMs = Date.now()) {
  const { dayKey } = getTimeBuckets(nowMs);
  return {
    dayKey,
    reqKey: `global_req:${dayKey}`,
    tokKey: `global_tok:${dayKey}`,
  };
}

export class ProxyQuotaStore {
  constructor({ dbUrl = "", env = process.env, forceMemory = false } = {}) {
    this.memory = new Map();
    this.dbUrl = forceMemory ? "" : (dbUrl || env.PROXY_LIMIT_DATABASE_URL || env.NEON_DATABASE_URL || "");
    this.sqlClientPromise = null;
    this.tableReady = false;
    this.ipPerMin = Math.max(1, Number(env.PROXY_IP_PER_MIN) || DEFAULT_IP_PER_MIN);
    this.ipPerDay = Math.max(1, Number(env.PROXY_IP_PER_DAY) || DEFAULT_IP_PER_DAY);
    this.sessionIpPerMin = Math.max(1, Number(env.PROXY_SESSION_IP_PER_MIN) || DEFAULT_SESSION_IP_PER_MIN);
    this.globalDailyReqCap = Math.max(1, Number(env.PROXY_GLOBAL_DAILY_REQ_CAP) || DEFAULT_GLOBAL_DAILY_REQ_CAP);
    this.globalDailyTokenCap = Math.max(1000, Number(env.PROXY_GLOBAL_DAILY_TOKEN_CAP) || DEFAULT_GLOBAL_DAILY_TOKEN_CAP);
  }

  async _getSql() {
    if (!this.dbUrl) return null;
    if (!this.sqlClientPromise) {
      this.sqlClientPromise = import("@neondatabase/serverless")
        .then(({ neon }) => neon(this.dbUrl))
        .catch(() => null);
    }
    const sql = await this.sqlClientPromise;
    if (!sql) return null;
    if (!this.tableReady) {
      await sql`
        CREATE TABLE IF NOT EXISTS owc_proxy_limits (
          bucket_key TEXT PRIMARY KEY,
          count BIGINT NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      this.tableReady = true;
    }
    return sql;
  }

  async _incrementBucket(bucketKey, delta) {
    const sql = await this._getSql().catch(() => null);
    if (sql) {
      try {
        const timeout = new Promise((_, reject) =>
          setTimeout(() => reject(new Error("quota_db_timeout")), 1500)
        );
        const query = sql`
          INSERT INTO owc_proxy_limits (bucket_key, count, updated_at)
          VALUES (${bucketKey}, ${delta}, NOW())
          ON CONFLICT (bucket_key)
          DO UPDATE SET count = owc_proxy_limits.count + EXCLUDED.count, updated_at = NOW()
          RETURNING count
        `;
        const rows = await Promise.race([query, timeout]);
        if (Array.isArray(rows) && rows[0] && rows[0].count !== undefined) {
          return Number(rows[0].count);
        }
      } catch {
        // Fall through to in-memory counter if Neon is momentarily unreachable
      }
    }
    const next = (this.memory.get(bucketKey) || 0) + delta;
    this.memory.set(bucketKey, next);
    if (this.memory.size > 5000) {
      const firstKey = this.memory.keys().next().value;
      if (firstKey) this.memory.delete(firstKey);
    }
    return next;
  }

  async checkSessionRateLimit(clientIp, nowMs = Date.now()) {
    const { minKey } = getTimeBuckets(nowMs);
    const ipId = hashIp(clientIp);
    const count = await this._incrementBucket(`sess_min:${ipId}:${minKey}`, 1);
    if (count > this.sessionIpPerMin) {
      return {
        allowed: false,
        status: 429,
        type: "rate_limit_error",
        message: "Too many session token requests. Please wait a minute.",
      };
    }
    return { allowed: true };
  }

  async checkAndConsume(clientIp, estimatedTokens = 500, nowMs = Date.now()) {
    const { minKey } = getTimeBuckets(nowMs);
    const { dayKey, reqKey, tokKey } = getGlobalBucketKeys(nowMs);
    const ipId = hashIp(clientIp);

    const [minCount, dayCount, globalReqCount, globalTokCount] = await Promise.all([
      this._incrementBucket(`ip_min:${ipId}:${minKey}`, 1),
      this._incrementBucket(`ip_day:${ipId}:${dayKey}`, 1),
      this._incrementBucket(reqKey, 1),
      this._incrementBucket(tokKey, Math.max(1, Math.floor(estimatedTokens))),
    ]);

    if (minCount > this.ipPerMin) {
      return {
        allowed: false,
        status: 429,
        type: "rate_limit_error",
        message: "Per-minute rate limit exceeded on hosted proxy. Please wait a minute or use BYOK.",
      };
    }
    if (dayCount > this.ipPerDay) {
      return {
        allowed: false,
        status: 429,
        type: "rate_limit_error",
        message: "Daily per-IP limit exceeded on hosted proxy. Please switch to BYOK.",
      };
    }
    if (globalReqCount > this.globalDailyReqCap || globalTokCount > this.globalDailyTokenCap) {
      console.error(
        "[OWC_BALANCE_ALERT]",
        JSON.stringify({
          event: "global_daily_budget_cap_reached",
          dayKey,
          globalReqCount,
          globalTokCount,
          at: new Date(nowMs).toISOString(),
        })
      );
      return {
        allowed: false,
        status: 503,
        type: "budget_cap_reached",
        message: "Daily hosted demo budget cap reached. Please use BYOK or try again tomorrow.",
      };
    }
    return { allowed: true, dayKey };
  }

  async reconcileTokens(dayKey, estimatedTokens, actualTokens) {
    if (!Number.isFinite(actualTokens) || actualTokens <= estimatedTokens) return;
    const delta = Math.floor(actualTokens - estimatedTokens);
    if (delta > 0) {
      await this._incrementBucket(`global_tok:${dayKey}`, delta);
    }
  }
}
