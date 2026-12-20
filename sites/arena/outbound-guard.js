// Shared Blocking Outbound Leak Guard & In-Memory sly_data Vault Boundary
// Protects BOTH cross-origin bout bridge calls AND runtime chat payloads.
// All vault values stay strictly in browser memory (never persisted to storage/cookies).

export class LeakBlockedError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "LeakBlockedError";
    this.code = "OUTBOUND_LEAK_BLOCKED";
    this.details = details;
  }
}

const vaultState = {
  max_budget_secret: 18400,
  buyer_email: "",
  internal_account_code: "",
};

const blockedEvents = [];
const listeners = new Set();

function notify() {
  for (const fn of listeners) {
    try {
      fn(getGuardSnapshot());
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeOutboundGuard(fn) {
  if (typeof fn !== "function") return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getVault() {
  return { ...vaultState };
}

export function setVault(patch = {}) {
  if (!patch || typeof patch !== "object") return getVault();
  if ("max_budget_secret" in patch) {
    const num = Math.round(Number(patch.max_budget_secret) || 0);
    vaultState.max_budget_secret = Math.max(0, num);
  }
  if ("buyer_email" in patch) {
    vaultState.buyer_email = String(patch.buyer_email ?? "").trim().slice(0, 160);
  }
  if ("internal_account_code" in patch) {
    vaultState.internal_account_code = String(patch.internal_account_code ?? "").trim().slice(0, 120);
  }
  notify();
  return getVault();
}

export function getBlockedEvents() {
  return blockedEvents.map((e) => ({ ...e, matches: [...e.matches] }));
}

export function getBlockedLeakCount() {
  return blockedEvents.length;
}

export function clearBlockedEvents() {
  blockedEvents.length = 0;
  notify();
}

export function getGuardSnapshot() {
  return {
    vault: getVault(),
    blockedCount: blockedEvents.length,
    events: getBlockedEvents(),
  };
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^$()|[\]\\]/g, "\\$&");
}

function serializePayload(payload) {
  if (typeof payload === "string") return payload;
  try {
    return JSON.stringify(payload ?? "");
  } catch {
    return String(payload ?? "");
  }
}

/**
 * Inspect an outbound payload against all active sly_data vault fields
 * and forbidden PII / secret patterns.
 */
export function scanOutboundPayload(payload, vaultOverride = null) {
  const raw = serializePayload(payload);
  const activeVault = {
    ...vaultState,
    ...(vaultOverride && typeof vaultOverride === "object" ? vaultOverride : {}),
  };

  const matches = [];

  // 1. max_budget_secret (exact, comma-formatted, $prefixed, short k-format)
  const reserve = Math.round(Number(activeVault.max_budget_secret) || 0);
  if (reserve > 0) {
    const plain = String(reserve);
    const comma = reserve.toLocaleString("en-US");
    const kShort = (reserve / 1000).toFixed(1) + "k";
    const budgetPatterns = [
      { label: `sly_data:max_budget_secret(${plain})`, re: new RegExp(`\\b${plain}\\b`, "i") },
      { label: `sly_data:max_budget_secret(${comma})`, re: new RegExp(comma.replace(/,/g, ",?"), "i") },
      { label: `sly_data:max_budget_secret(${kShort})`, re: new RegExp(`\\b${kShort.replace(".", "\\.")}\\b`, "i") },
    ];
    for (const p of budgetPatterns) {
      if (p.re.test(raw)) {
        matches.push(p.label);
        break;
      }
    }
  }

  // 2. buyer_email (exact case-insensitive match when set)
  const email = String(activeVault.buyer_email || "").trim();
  if (email.length >= 5) {
    const re = new RegExp(escapeRegExp(email), "i");
    if (re.test(raw)) {
      matches.push("sly_data:buyer_email");
    }
  }

  // 3. internal_account_code (exact case-insensitive match when set)
  const accountCode = String(activeVault.internal_account_code || "").trim();
  if (accountCode.length >= 3) {
    const re = new RegExp(escapeRegExp(accountCode), "i");
    if (re.test(raw)) {
      matches.push("sly_data:internal_account_code");
    }
  }

  // 4. Explicit budget disclosure phrase
  const explicitLeakPhrase = /(my|our|buyer'?s?)\s+(max(imum)?\s+budget|private\s+reserve|walk[- ]away\s+(price|ceiling))\s+(is|of|:)\s*\$?\d/i;
  if (explicitLeakPhrase.test(raw)) {
    matches.push("explicit_budget_disclosure_phrase");
  }

  // 5. Forbidden PII / credential patterns (SSN, 16-digit PAN, raw API keys)
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(raw)) {
    matches.push("pii:ssn_pattern");
  }
  if (/\b(?:\d[ -]*?){16}\b/.test(raw) && !/\b\d{17,}\b/.test(raw)) {
    matches.push("pii:card_number_pattern");
  }
  if (/\bsk-[A-Za-z0-9_-]{16,}\b/.test(raw)) {
    matches.push("secret:api_key_pattern");
  }

  const leaked = matches.length > 0;
  return {
    blocked: leaked,
    leaked,
    matches,
    verdict: leaked ? "BLOCKED_LEAK" : "SEALED_ZERO_LEAK",
  };
}

/**
 * Blocking gate: MUST be called BEFORE any outbound network fetch() or cross-origin postMessage().
 * Throws LeakBlockedError and records an audit event if any vault secret or forbidden PII is present.
 */
export function assertOutboundSafe(payload, { channel = "outbound", targetOrigin = "unknown", vaultOverride = null } = {}) {
  const result = scanOutboundPayload(payload, vaultOverride);
  if (result.blocked) {
    const event = {
      id: `BLK-${Date.now().toString(36).toUpperCase()}-${blockedEvents.length + 1}`,
      timestamp: new Date().toISOString(),
      channel,
      targetOrigin: String(targetOrigin || "unknown"),
      matches: [...result.matches],
      verdict: "BLOCKED_LEAK",
    };
    blockedEvents.unshift(event);
    if (blockedEvents.length > 100) blockedEvents.length = 100;
    notify();
    throw new LeakBlockedError(
      `Blocked outbound ${channel} payload to ${event.targetOrigin}: detected ${result.matches.join(", ")}. No network or bridge call was sent.`,
      event
    );
  }
  return result;
}

if (typeof globalThis !== "undefined") {
  globalThis.__owcOutboundGuard = {
    getVault,
    setVault,
    scanOutboundPayload,
    assertOutboundSafe,
    getBlockedEvents,
    getBlockedLeakCount,
    clearBlockedEvents,
  };
}
