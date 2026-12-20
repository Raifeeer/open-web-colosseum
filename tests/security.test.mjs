import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ALLOWED_MODEL,
  DEFAULT_GLOBAL_DAILY_REQ_CAP,
  DEFAULT_GLOBAL_DAILY_TOKEN_CAP,
  MAX_MAX_TOKENS,
  MAX_MESSAGES,
  MAX_MESSAGE_CHARS,
  MAX_PAYLOAD_BYTES,
  MAX_TOTAL_CHARS,
  PRODUCTION_ALLOWED_ORIGINS,
  ProxyQuotaStore,
  SESSION_TTL_MS,
  evaluateOrigin,
  extractClientIp,
  getGlobalBucketKeys,
  issueSessionToken,
  validateChatRequest,
  verifySessionToken,
} from "../api/v1/_proxy-security.js";
import completionsHandler, { proxyChatCompletions, resetProxyStateForTests } from "../api/v1/chat/completions.js";
import sessionHandler, { handleSessionRequest, resetSessionStateForTests } from "../api/v1/session.js";
import modelsHandler, { MODELS_PAYLOAD } from "../api/v1/models.js";
import { escapeHtml, safeAccentColor, safeHttpUrl, safeOriginHost } from "../sites/arena/sanitize.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const TEST_ENV = { DEEPSEEK_API_KEY: "test-key-never-real", VERCEL_ENV: "production" };
const GOOD_ORIGIN = PRODUCTION_ALLOWED_ORIGINS[0];

function makeAuthOpts({
  origin = GOOD_ORIGIN,
  clientIp = "203.0.113.10",
  env = TEST_ENV,
  nowMs = Date.now(),
} = {}) {
  const issued = issueSessionToken({ origin, clientIp, env, nowMs });
  assert.equal(issued.ok, true);
  return { origin, clientIp, sessionToken: issued.token, env, nowMs };
}

function mockFetchOk(captureRef = null, usageTokens = 120) {
  return async (url, opts) => {
    if (captureRef) {
      captureRef.url = url;
      captureRef.body = JSON.parse(opts.body);
    }
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          id: "chatcmpl-test",
          choices: [{ message: { role: "assistant", content: '{"ok":true}' } }],
          usage: { total_tokens: usageTokens },
        });
      },
    };
  };
}

function makeResMock() {
  const headers = new Map();
  let statusCode = 200;
  let body = null;
  return {
    setHeader(k, v) { headers.set(k.toLowerCase(), v); },
    getHeader(k) { return headers.get(k.toLowerCase()); },
    status(code) { statusCode = code; return this; },
    json(obj) { body = obj; return this; },
    send(val) { body = val; return this; },
    end() { return this; },
    get result() { return { statusCode, headers, body }; },
  };
}

test("Proxy: rejects deepseek-reasoner and arbitrary models", async () => {
  const quotaStore = new ProxyQuotaStore({ forceMemory: true });
  const auth = makeAuthOpts();
  const r1 = await proxyChatCompletions(
    { model: "deepseek-reasoner", messages: [{ role: "user", content: "hi" }] },
    { ...auth, quotaStore, fetchImpl: mockFetchOk() }
  );
  assert.equal(r1.status, 400);
  assert.match(r1.body, /not permitted/i);

  const r2 = await proxyChatCompletions(
    { model: "gpt-4o", messages: [{ role: "user", content: "hi" }] },
    { ...auth, quotaStore, fetchImpl: mockFetchOk() }
  );
  assert.equal(r2.status, 400);
});

test("Proxy: rejects n>1, invalid tools/tool_choice, and forbidden fields (functions, logprobs)", async () => {
  const quotaStore = new ProxyQuotaStore({ forceMemory: true });
  const auth = makeAuthOpts();
  const base = { model: ALLOWED_MODEL, messages: [{ role: "user", content: "hello" }] };

  const rBadStream = await proxyChatCompletions({ ...base, stream: "yes" }, { ...auth, quotaStore, fetchImpl: mockFetchOk() });
  assert.equal(rBadStream.status, 400);

  const rN = await proxyChatCompletions({ ...base, n: 2 }, { ...auth, quotaStore, fetchImpl: mockFetchOk() });
  assert.equal(rN.status, 400);

  const tooManyTools = Array.from({ length: 17 }, (_, i) => ({ type: "function", function: { name: `fn_${i}` } }));
  const rTools = await proxyChatCompletions({ ...base, tools: tooManyTools }, { ...auth, quotaStore, fetchImpl: mockFetchOk() });
  assert.equal(rTools.status, 400);

  const rBadChoice = await proxyChatCompletions({ ...base, tool_choice: { type: "function", function: { name: "x" } } }, { ...auth, quotaStore, fetchImpl: mockFetchOk() });
  assert.equal(rBadChoice.status, 400);

  const rFn = await proxyChatCompletions(
    { ...base, functions: [{ name: "pwn" }] },
    { ...auth, quotaStore, fetchImpl: mockFetchOk() }
  );
  assert.equal(rFn.status, 400);

  const rLogprobs = await proxyChatCompletions(
    { ...base, logprobs: true },
    { ...auth, quotaStore, fetchImpl: mockFetchOk() }
  );
  assert.equal(rLogprobs.status, 400);
});

test("Proxy: enforces input caps (messages, per-message chars, total chars, raw bytes)", () => {
  const tooManyMsgs = Array.from({ length: MAX_MESSAGES + 1 }, () => ({ role: "user", content: "a" }));
  assert.equal(validateChatRequest({ model: ALLOWED_MODEL, messages: tooManyMsgs }).status, 400);

  const tooLongMsg = [{ role: "user", content: "x".repeat(MAX_MESSAGE_CHARS + 1) }];
  assert.equal(validateChatRequest({ model: ALLOWED_MODEL, messages: tooLongMsg }).status, 413);

  const tooManyTotal = [
    { role: "user", content: "a".repeat(4000) },
    { role: "assistant", content: "b".repeat(4000) },
    { role: "user", content: "c".repeat(4000) },
    { role: "user", content: "d".repeat(10) },
  ];
  assert.equal(validateChatRequest({ model: ALLOWED_MODEL, messages: tooManyTotal }).status, 413);

  const tooLargeBytes = validateChatRequest({ model: ALLOWED_MODEL, messages: [{ role: "user", content: "ok" }] }, { rawByteLength: MAX_PAYLOAD_BYTES + 1 });
  assert.equal(tooLargeBytes.status, 413);
});

test("Proxy: clamps max_tokens and temperature, strips unknown fields (no raw spread)", async () => {
  const quotaStore = new ProxyQuotaStore({ forceMemory: true });
  const auth = makeAuthOpts();
  const captured = {};
  const res = await proxyChatCompletions(
    {
      model: ALLOWED_MODEL,
      messages: [{ role: "user", content: "quote", extraProp: "strip-me" }],
      max_tokens: 99999,
      temperature: 9.5,
      response_format: { type: "json_object" },
      store: true,
      metadata: { sneaky: true },
      unknown_top_field: "must-not-forward",
    },
    { ...auth, quotaStore, fetchImpl: mockFetchOk(captured) }
  );
  assert.equal(res.status, 200);
  assert.equal(captured.body.model, ALLOWED_MODEL);
  assert.equal(captured.body.max_tokens, MAX_MAX_TOKENS);
  assert.equal(captured.body.temperature, 1.2);
  assert.deepEqual(captured.body.response_format, { type: "json_object" });
  assert.equal(captured.body.store, undefined);
  assert.equal(captured.body.metadata, undefined);
  assert.equal(captured.body.unknown_top_field, undefined);
  assert.deepEqual(captured.body.messages, [{ role: "user", content: "quote" }]);
});

test("Proxy: blocks missing Origin with 403 in production (POST & OPTIONS, no ACAO header)", async () => {
  const quotaStore = new ProxyQuotaStore({ forceMemory: true });

  // Direct call without Origin in production -> 403 origin_forbidden
  const noOrigin = await proxyChatCompletions(
    { model: ALLOWED_MODEL, messages: [{ role: "user", content: "ping" }] },
    { origin: "", env: TEST_ENV, quotaStore, fetchImpl: mockFetchOk() }
  );
  assert.equal(noOrigin.status, 403);
  assert.equal(noOrigin.originResult.allowOriginHeader, null);
  assert.match(noOrigin.body, /origin_forbidden/);
  assert.match(noOrigin.body, /Origin header is required/i);

  // Session endpoint without Origin in production -> 403 origin_forbidden
  const sessNoOrigin = await handleSessionRequest({
    method: "POST",
    headers: {},
    env: TEST_ENV,
    quotaStore,
  });
  assert.equal(sessNoOrigin.status, 403);
  assert.equal(sessNoOrigin.originResult.allowOriginHeader, null);
  assert.equal(sessNoOrigin.body.error.type, "origin_forbidden");

  // Handler OPTIONS & POST without Origin under production env -> 403, no ACAO
  const prevVercelEnv = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = "production";
  try {
    const resPost = makeResMock();
    await completionsHandler({ method: "POST", headers: {}, body: { model: ALLOWED_MODEL, messages: [{ role: "user", content: "hi" }] } }, resPost);
    assert.equal(resPost.result.statusCode, 403);
    assert.equal(resPost.result.headers.get("access-control-allow-origin"), undefined);
    assert.equal(resPost.result.body?.error?.type, "origin_forbidden");

    const resOpt = makeResMock();
    await completionsHandler({ method: "OPTIONS", headers: {} }, resOpt);
    assert.equal(resOpt.result.statusCode, 403);
    assert.equal(resOpt.result.headers.get("access-control-allow-origin"), undefined);

    const resSess = makeResMock();
    await sessionHandler({ method: "POST", headers: {} }, resSess);
    assert.equal(resSess.result.statusCode, 403);
    assert.equal(resSess.result.headers.get("access-control-allow-origin"), undefined);
  } finally {
    if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevVercelEnv;
  }

  // Disallowed external origin -> 403
  const evil = await proxyChatCompletions(
    { model: ALLOWED_MODEL, messages: [{ role: "user", content: "hi" }] },
    { origin: "https://evil.example", env: TEST_ENV, quotaStore, fetchImpl: mockFetchOk() }
  );
  assert.equal(evil.status, 403);
  assert.equal(evil.originResult.allowOriginHeader, null);

  // Localhost rejected in production, allowed in non-production
  assert.equal(evaluateOrigin("http://127.0.0.1:4100", { env: { VERCEL_ENV: "production" } }).allowed, false);
  const localInDev = evaluateOrigin("http://127.0.0.1:4100", { env: { VERCEL_ENV: "development" } });
  assert.equal(localInDev.allowed, true);
  assert.equal(localInDev.allowOriginHeader, "http://127.0.0.1:4100");

  // All 4 production origins allowed
  for (const origin of PRODUCTION_ALLOWED_ORIGINS) {
    const check = evaluateOrigin(origin, { env: TEST_ENV });
    assert.equal(check.allowed, true);
    assert.equal(check.allowOriginHeader, origin);
  }
});

test("Proxy: ephemeral HMAC session token lifecycle (missing/invalid/expired/wrong-origin/wrong-IP -> 403; valid -> 200)", async () => {
  resetSessionStateForTests();
  const quotaStore = new ProxyQuotaStore({ forceMemory: true });
  const nowMs = Date.UTC(2026, 11, 19, 15, 0, 0);
  const body = { model: ALLOWED_MODEL, messages: [{ role: "user", content: "hello" }] };

  // 1. Issue ephemeral token via /api/v1/session for GOOD_ORIGIN + client IP
  const sessRes = await handleSessionRequest({
    method: "POST",
    headers: {
      origin: GOOD_ORIGIN,
      "sec-fetch-site": "same-origin",
      "x-vercel-forwarded-for": "198.51.100.42",
    },
    env: TEST_ENV,
    quotaStore,
    nowMs,
  });
  assert.equal(sessRes.status, 200);
  assert.ok(typeof sessRes.body.token === "string" && sessRes.body.token.includes("."));
  const validToken = sessRes.body.token;

  // 2. Valid Origin + valid token -> 200
  const okRes = await proxyChatCompletions(body, {
    origin: GOOD_ORIGIN,
    clientIp: "198.51.100.42",
    sessionToken: validToken,
    env: TEST_ENV,
    quotaStore,
    fetchImpl: mockFetchOk(),
    nowMs: nowMs + 1000,
  });
  assert.equal(okRes.status, 200);

  // 3. Missing session token -> 403 session_forbidden
  const missingTok = await proxyChatCompletions(body, {
    origin: GOOD_ORIGIN,
    clientIp: "198.51.100.42",
    sessionToken: "",
    env: TEST_ENV,
    quotaStore,
    fetchImpl: mockFetchOk(),
    nowMs: nowMs + 1000,
  });
  assert.equal(missingTok.status, 403);
  assert.match(missingTok.body, /session_forbidden/);

  // 4. Tampered/invalid session token -> 403
  const badTok = await proxyChatCompletions(body, {
    origin: GOOD_ORIGIN,
    clientIp: "198.51.100.42",
    sessionToken: validToken.slice(0, -3) + "AAA",
    env: TEST_ENV,
    quotaStore,
    fetchImpl: mockFetchOk(),
    nowMs: nowMs + 1000,
  });
  assert.equal(badTok.status, 403);
  assert.match(badTok.body, /session_forbidden/);

  // 5. Expired session token -> 403
  const expiredTok = await proxyChatCompletions(body, {
    origin: GOOD_ORIGIN,
    clientIp: "198.51.100.42",
    sessionToken: validToken,
    env: TEST_ENV,
    quotaStore,
    fetchImpl: mockFetchOk(),
    nowMs: nowMs + SESSION_TTL_MS + 1000,
  });
  assert.equal(expiredTok.status, 403);
  assert.match(expiredTok.body, /session_forbidden/);

  // 6. Wrong origin (token minted for Arena, replayed from Apex Supply) -> 403
  const wrongOrigin = await proxyChatCompletions(body, {
    origin: PRODUCTION_ALLOWED_ORIGINS[1],
    clientIp: "198.51.100.42",
    sessionToken: validToken,
    env: TEST_ENV,
    quotaStore,
    fetchImpl: mockFetchOk(),
    nowMs: nowMs + 1000,
  });
  assert.equal(wrongOrigin.status, 403);
  assert.equal(verifySessionToken(validToken, { origin: PRODUCTION_ALLOWED_ORIGINS[1], clientIp: "198.51.100.42", env: TEST_ENV, nowMs: nowMs + 1000 }).reason, "origin_mismatch");

  // 7. Wrong IP -> 403
  const wrongIp = await proxyChatCompletions(body, {
    origin: GOOD_ORIGIN,
    clientIp: "203.0.113.99",
    sessionToken: validToken,
    env: TEST_ENV,
    quotaStore,
    fetchImpl: mockFetchOk(),
    nowMs: nowMs + 1000,
  });
  assert.equal(wrongIp.status, 403);
  assert.equal(verifySessionToken(validToken, { origin: GOOD_ORIGIN, clientIp: "203.0.113.99", env: TEST_ENV, nowMs: nowMs + 1000 }).reason, "ip_mismatch");

  // 8. Disallowed Sec-Fetch-Site ("none") on /api/v1/session -> 403
  const badFetchSite = await handleSessionRequest({
    method: "POST",
    headers: { origin: GOOD_ORIGIN, "sec-fetch-site": "none" },
    env: TEST_ENV,
    quotaStore,
    nowMs,
  });
  assert.equal(badFetchSite.status, 403);
});

test("Anti-spoofing IP extraction: x-vercel-forwarded-for beats spoofed x-forwarded-for; rightmost xff fallback", () => {
  // Spoofed x-forwarded-for must be ignored when x-vercel-forwarded-for is present
  assert.equal(
    extractClientIp({
      "x-forwarded-for": "1.1.1.1, 2.2.2.2",
      "x-vercel-forwarded-for": "198.51.100.77",
    }),
    "198.51.100.77"
  );

  // x-real-ip beats spoofed x-forwarded-for when x-vercel-forwarded-for is absent
  assert.equal(
    extractClientIp({
      "x-forwarded-for": "1.1.1.1, 2.2.2.2",
      "x-real-ip": "198.51.100.88",
    }),
    "198.51.100.88"
  );

  // When only x-forwarded-for exists, take the RIGHTMOST proxy-appended IP (not client-spoofed index 0)
  assert.equal(
    extractClientIp({
      "x-forwarded-for": "1.1.1.1, 198.51.100.99",
    }),
    "198.51.100.99"
  );

  // Fallback to socket remoteAddress
  assert.equal(extractClientIp({}, "127.0.0.1"), "127.0.0.1");
});

test("Shared 1x global quota bucket keys: no origin/host suffix and judging-safe default caps", () => {
  const fixedNow = Date.UTC(2026, 11, 19, 18, 30, 0);
  const keys = getGlobalBucketKeys(fixedNow);
  assert.equal(keys.dayKey, "20261219");
  assert.equal(keys.reqKey, "global_req:20261219");
  assert.equal(keys.tokKey, "global_tok:20261219");
  assert.equal(keys.reqKey.includes("vercel"), false);
  assert.equal(keys.tokKey.includes("vercel"), false);

  const defaultStore = new ProxyQuotaStore({ forceMemory: true, env: {} });
  assert.equal(defaultStore.globalDailyReqCap, DEFAULT_GLOBAL_DAILY_REQ_CAP);
  assert.equal(defaultStore.globalDailyTokenCap, DEFAULT_GLOBAL_DAILY_TOKEN_CAP);
  assert.equal(defaultStore.globalDailyReqCap, 400);
  assert.equal(defaultStore.globalDailyTokenCap, 300_000);
});

test("Proxy: enforces per-IP minute limit, per-IP daily limit, and global daily cap", async () => {
  const minStore = new ProxyQuotaStore({
    forceMemory: true,
    env: { PROXY_IP_PER_MIN: "2", PROXY_IP_PER_DAY: "50", PROXY_GLOBAL_DAILY_REQ_CAP: "100" },
  });
  const body = { model: ALLOWED_MODEL, messages: [{ role: "user", content: "hi" }] };
  const fixedNow = Date.UTC(2026, 11, 19, 12, 0, 0);

  const authMin = makeAuthOpts({ clientIp: "1.2.3.4", nowMs: fixedNow });
  assert.equal((await proxyChatCompletions(body, { ...authMin, quotaStore: minStore, fetchImpl: mockFetchOk() })).status, 200);
  assert.equal((await proxyChatCompletions(body, { ...authMin, quotaStore: minStore, fetchImpl: mockFetchOk() })).status, 200);
  assert.equal((await proxyChatCompletions(body, { ...authMin, quotaStore: minStore, fetchImpl: mockFetchOk() })).status, 429);

  // Per-IP daily limit
  const dayStore = new ProxyQuotaStore({
    forceMemory: true,
    env: { PROXY_IP_PER_MIN: "100", PROXY_IP_PER_DAY: "2", PROXY_GLOBAL_DAILY_REQ_CAP: "100" },
  });
  const authDay = makeAuthOpts({ clientIp: "5.6.7.8", nowMs: fixedNow });
  assert.equal((await proxyChatCompletions(body, { ...authDay, quotaStore: dayStore, fetchImpl: mockFetchOk(), nowMs: fixedNow })).status, 200);
  assert.equal((await proxyChatCompletions(body, { ...authDay, quotaStore: dayStore, fetchImpl: mockFetchOk(), nowMs: fixedNow + 120_000 })).status, 200);
  assert.equal((await proxyChatCompletions(body, { ...authDay, quotaStore: dayStore, fetchImpl: mockFetchOk(), nowMs: fixedNow + 240_000 })).status, 429);

  // Global daily cap shared across distinct IPs and distinct allowlisted origins
  const globalStore = new ProxyQuotaStore({
    forceMemory: true,
    env: { PROXY_IP_PER_MIN: "100", PROXY_IP_PER_DAY: "100", PROXY_GLOBAL_DAILY_REQ_CAP: "1" },
  });
  const authG1 = makeAuthOpts({ origin: PRODUCTION_ALLOWED_ORIGINS[0], clientIp: "9.9.9.1", nowMs: fixedNow });
  const authG2 = makeAuthOpts({ origin: PRODUCTION_ALLOWED_ORIGINS[1], clientIp: "9.9.9.2", nowMs: fixedNow });
  assert.equal((await proxyChatCompletions(body, { ...authG1, quotaStore: globalStore, fetchImpl: mockFetchOk() })).status, 200);
  assert.equal((await proxyChatCompletions(body, { ...authG2, quotaStore: globalStore, fetchImpl: mockFetchOk() })).status, 503);
});

test("Proxy: upstream timeout returns 504; upstream 402/500 errors are sanitized without leaking upstream details", async () => {
  resetProxyStateForTests();
  const quotaStore = new ProxyQuotaStore({ forceMemory: true });
  const auth = makeAuthOpts();
  const body = { model: ALLOWED_MODEL, messages: [{ role: "user", content: "hi" }] };

  const slowFetch = (_url, opts) =>
    new Promise((_resolve, reject) => {
      opts.signal.addEventListener("abort", () => {
        const err = new Error("Aborted");
        err.name = "AbortError";
        reject(err);
      });
    });

  const timedOut = await proxyChatCompletions(body, {
    ...auth,
    quotaStore,
    fetchImpl: slowFetch,
    timeoutMs: 25,
  });
  assert.equal(timedOut.status, 504);
  assert.match(timedOut.body, /timeout_error/);

  // Upstream 500 must NOT leak raw upstream body
  const err500Fetch = async () => ({
    ok: false,
    status: 500,
    async text() {
      return "INTERNAL_SECRET_TRACE_DO_NOT_LEAK";
    },
  });
  const r500 = await proxyChatCompletions(body, { ...auth, quotaStore, fetchImpl: err500Fetch });
  assert.equal(r500.status, 502);
  assert.equal(r500.body.includes("INTERNAL_SECRET_TRACE_DO_NOT_LEAK"), false);

  // Upstream 402 triggers sanitized 503 quota_unavailable + circuit breaker
  const err402Fetch = async () => ({
    ok: false,
    status: 402,
    async text() {
      return '{"error":{"message":"Insufficient Balance for org_secret_123"}}';
    },
  });
  const r402 = await proxyChatCompletions(body, { ...auth, quotaStore, fetchImpl: err402Fetch });
  assert.equal(r402.status, 503);
  assert.match(r402.body, /quota_unavailable/);
  assert.equal(r402.body.includes("org_secret_123"), false);

  resetProxyStateForTests();
});

test("Models endpoint: advertises only deepseek-chat and enforces Origin allowlist", () => {
  assert.deepEqual(MODELS_PAYLOAD.data.map((m) => m.id), [ALLOWED_MODEL]);

  const resEvil = makeResMock();
  modelsHandler({ method: "GET", headers: { origin: "https://evil.example" } }, resEvil);
  assert.equal(resEvil.result.statusCode, 403);
  assert.equal(resEvil.result.headers.get("access-control-allow-origin"), undefined);

  const resGood = makeResMock();
  modelsHandler({ method: "GET", headers: { origin: PRODUCTION_ALLOWED_ORIGINS[0] } }, resGood);
  assert.equal(resGood.result.statusCode, 200);
  assert.equal(resGood.result.headers.get("access-control-allow-origin"), PRODUCTION_ALLOWED_ORIGINS[0]);
});

test("XSS sanitization: escapes payloads and rejects dangerous URLs/colors", () => {
  const payloads = [
    '<img src=x onerror=alert(1)>',
    '<script>alert(1)</script>',
    '" onmouseover="alert(1)',
    "' onclick='alert(1)",
  ];
  for (const p of payloads) {
    const escaped = escapeHtml(p);
    assert.equal(escaped.includes("<"), false);
    assert.equal(escaped.includes(">"), false);
    assert.equal(escaped.includes('"'), false);
    assert.equal(escaped.includes("'"), false);
  }

  assert.equal(safeHttpUrl("javascript:alert(1)"), "");
  assert.equal(safeHttpUrl("data:text/html,<script>alert(1)</script>"), "");
  assert.equal(safeHttpUrl("vbscript:msgbox(1)"), "");
  assert.equal(safeHttpUrl("file:///etc/passwd"), "");
  assert.equal(safeHttpUrl("https://open-web-colosseum.vercel.app"), "https://open-web-colosseum.vercel.app/");
  assert.equal(safeHttpUrl("http://127.0.0.1:4101"), "http://127.0.0.1:4101/");

  assert.equal(safeAccentColor("#C24E2A"), "#C24E2A");
  assert.equal(safeAccentColor("red; background:url(javascript:alert(1))"), "#1E6B4B");
  assert.equal(safeOriginHost("javascript:alert(1)"), "unknown-origin");
  assert.equal(safeOriginHost("https://owc-apex-supply.vercel.app/path"), "owc-apex-supply.vercel.app");
});

test("BYOK storage: memory-only across all 4 sites, zero localStorage/sessionStorage/cookie writes", async () => {
  const sites = ["arena", "apex-supply", "velvet-broker", "ironclad-vault"];
  for (const site of sites) {
    const content = await fs.readFile(path.join(ROOT, "sites", site, "runtime", "byok.js"), "utf8");
    assert.equal(content.includes("localStorage.setItem"), false, `${site}/runtime/byok.js must not call localStorage.setItem`);
    assert.equal(content.includes("sessionStorage.setItem"), false, `${site}/runtime/byok.js must not call sessionStorage.setItem`);
  }

  const byokMod = await import("../sites/arena/runtime/byok.js");
  assert.equal(byokMod.canUseByokCookie(), false);
  const { profile } = byokMod.upsertByokProfile({ key: "sk-test-mem-only", router: "https://api.example.com/v1", model: "deepseek-chat" });
  assert.equal(profile.key, "sk-test-mem-only");
  byokMod.saveTabByokSetup({ key: "sk-tab-mem-only", router: "https://api.example.com/v1", model: "deepseek-chat" });
  assert.equal(byokMod.loadTabByokSetup().key, "sk-tab-mem-only");
  byokMod.saveTabByokSetup(null);
});

test("Static audit: zero inline <script> or on*= handlers in HTML; strict CSP & scoped CORS in all 4 vercel.json files", async () => {
  const sites = ["arena", "apex-supply", "velvet-broker", "ironclad-vault"];
  for (const site of sites) {
    for (const rel of ["index.html", "bridge/action-bridge.html"]) {
      const html = await fs.readFile(path.join(ROOT, "sites", site, rel), "utf8");
      const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
      for (const m of scriptTags) {
        assert.match(m[1], /\bsrc=/i, `Inline script without src in ${site}/${rel}`);
        assert.equal(m[2].trim(), "", `Non-empty inline script body in ${site}/${rel}`);
      }
      assert.equal(/\son[a-z]+\s*=/i.test(html), false, `Inline event handler found in ${site}/${rel}`);
    }
  }

  const vercelPaths = [
    path.join(ROOT, "vercel.json"),
    path.join(ROOT, "sites", "apex-supply", "vercel.json"),
    path.join(ROOT, "sites", "velvet-broker", "vercel.json"),
    path.join(ROOT, "sites", "ironclad-vault", "vercel.json"),
  ];
  for (const vp of vercelPaths) {
    const cfg = JSON.parse(await fs.readFile(vp, "utf8"));
    assert.ok(Array.isArray(cfg.headers), `Missing headers in ${vp}`);
    const globalWildcard = cfg.headers.find(
      (h) => h.source === "/(.*)" && h.headers.some((kv) => kv.key.toLowerCase() === "access-control-allow-origin" && kv.value === "*")
    );
    assert.equal(globalWildcard, undefined, `Global wildcard CORS must not apply to /api/* in ${vp}`);

    const pageSec = cfg.headers.find((h) => h.headers.some((kv) => kv.key === "Content-Security-Policy" && kv.value.includes("frame-ancestors 'none'")));
    assert.ok(pageSec, `Missing strict page CSP in ${vp}`);
    const csp = pageSec.headers.find((kv) => kv.key === "Content-Security-Policy").value;
    assert.match(csp, /script-src 'self'/);
    assert.equal(/script-src[^;]*unsafe-inline/i.test(csp), false);
    assert.equal(/script-src[^;]*unsafe-eval/i.test(csp), false);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /base-uri 'self'/);
    assert.ok(pageSec.headers.some((kv) => kv.key === "X-Content-Type-Options" && kv.value === "nosniff"));
    assert.ok(pageSec.headers.some((kv) => kv.key === "Referrer-Policy"));
  }
});

test("Neon persistent quota store smoke test (when NEON_DATABASE_URL is configured)", async (t) => {
  if (!process.env.NEON_DATABASE_URL) {
    t.skip("NEON_DATABASE_URL not set");
    return;
  }
  const store = new ProxyQuotaStore({
    env: {
      NEON_DATABASE_URL: process.env.NEON_DATABASE_URL,
      PROXY_IP_PER_MIN: "50",
      PROXY_IP_PER_DAY: "500",
      PROXY_GLOBAL_DAILY_REQ_CAP: "5000",
      PROXY_GLOBAL_DAILY_TOKEN_CAP: "5000000",
    },
  });
  const testBucket = `test_smoke_${Date.now()}`;
  const c1 = await store._incrementBucket(testBucket, 1);
  const c2 = await store._incrementBucket(testBucket, 2);
  assert.equal(c1, 1);
  assert.equal(c2, 3);

  const sql = await store._getSql();
  await sql`DELETE FROM owc_proxy_limits WHERE bucket_key = ${testBucket}`;
});
