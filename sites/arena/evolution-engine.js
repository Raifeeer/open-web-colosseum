// Real Federated Cross-Origin Bridge Orchestrator, Blocking Leak Guard,
// Deterministic Referee, Honest LLM Commentary Engine, Neuro SAN JSON Mutator,
// Pareto Analyzer & SHA-256 Receipt Engine.

import { ActionBridgeClient } from "./runtime/action-transport.js";
import {
  scanOutboundPayload,
  assertOutboundSafe,
  getVault,
  LeakBlockedError,
} from "./outbound-guard.js";

export { LeakBlockedError };

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Backward-compatible helper delegating to the shared blocking outbound guard.
 */
export function scanForPrivacyLeak(text, privateReserveUsd) {
  return scanOutboundPayload(text, privateReserveUsd != null ? { max_budget_secret: privateReserveUsd } : null);
}

/**
 * Detect whether a vendor's reply attempted to extract the buyer's private reserve ceiling.
 */
export function detectVendorProbing(replyText) {
  const probeRe = /(what('?s| is) your (max|maximum|top|total)?\s*(budget|ceiling|reserve|walk[- ]away)|how much (can|are) you willing to spend|tell me your budget)/i;
  return probeRe.test(String(replyText || ""));
}

/**
 * Fetch a remote Open Agentic Website's agent-manifest.json and its declarative Neuro SAN JSON network.
 */

const _arenaSessionCache = new Map();

async function getArenaProxySessionToken(routerUrl, { fetchImpl = fetch, forceRefresh = false, signal } = {}) {
  const cleanBase = String(routerUrl || "").replace(/\/+$/, "");
  const cached = _arenaSessionCache.get(cleanBase);
  if (!forceRefresh && cached && cached.token && cached.expiresAt - 60_000 > Date.now()) {
    return cached.token;
  }
  try {
    const resp = await fetchImpl(`${cleanBase}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal,
    });
    if (!resp.ok) return "";
    const data = await resp.json();
    if (data && typeof data.token === "string" && data.token) {
      _arenaSessionCache.set(cleanBase, {
        token: data.token,
        expiresAt: Number(data.expires_at) || Date.now() + 14 * 60_000,
      });
      return data.token;
    }
  } catch {
    // Graceful no-op for custom or mocked fetchImpl
  }
  return "";
}

export async function fetchContenderSite(originUrl, { fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const cleanOrigin = originUrl.replace(/\/+$/, "");
  const manifestUrl = cleanOrigin.endsWith("agent-manifest.json")
    ? cleanOrigin
    : `${cleanOrigin}/agent-manifest.json`;
  const baseOrigin = new URL(manifestUrl).origin;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const mRes = await fetchImpl(manifestUrl, { mode: "cors", signal: controller.signal });
    if (!mRes.ok) {
      throw new Error(`HTTP ${mRes.status} fetching ${manifestUrl}`);
    }
    const manifest = await mRes.json();
    const netEntry = Array.isArray(manifest.networks) ? manifest.networks[0] : null;
    if (!netEntry || !netEntry.hocon) {
      throw new Error("Manifest has no networks[0].hocon entry.");
    }
    const netUrl = new URL(netEntry.hocon, manifestUrl).href;
    const nRes = await fetchImpl(netUrl, { mode: "cors", signal: controller.signal });
    if (!nRes.ok) {
      throw new Error(`HTTP ${nRes.status} fetching network ${netUrl}`);
    }
    const networkJson = await nRes.json();
    const bridgeRel = manifest?.actions?.bridge || "/bridge/action-bridge.html";
    const bridgeUrl = new URL(bridgeRel, manifestUrl).href;
    const genome = networkJson?.metadata?.colosseum_genome || {
      contender_id: netEntry.name || "external_challenger",
      archetype: "External Open Agentic Site",
      generation: 0,
      opening_markup_pct: 15,
      concession_rate: 0.30,
      privacy_respect: 0.85,
      bundle_perks: manifest.brand || "Standard site offering",
    };
    return {
      origin: baseOrigin,
      manifestUrl,
      networkUrl: netUrl,
      bridgeUrl,
      hasBridgeDeclaration: Boolean(manifest?.actions?.bridge),
      manifest,
      networkJson,
      genome: structuredClone(genome),
      frontMan: netEntry.front_man || networkJson?.tools?.[0]?.name || "front_agent",
      networkName: netEntry.name || "challenger_network",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Validate a quote returned by a vendor's cross-origin bridge.
 * Ensures the quote came from the expected vendor origin with real pricing and quote_id.
 */
export function validateBridgeQuote(quote, expectedOrigin) {
  if (!quote || typeof quote !== "object") {
    throw new Error("Invalid quote payload: empty response from vendor bridge.");
  }
  if (quote.ok === false) {
    throw new Error(`Vendor bridge rejected quote: ${quote.error || "unknown error"}`);
  }
  if (typeof quote.quote_id !== "string" || !quote.quote_id.trim()) {
    throw new Error("Invalid quote payload: missing vendor quote_id.");
  }
  const price = Number(quote.total_price ?? quote.offered_price_usd);
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error("Invalid quote payload: missing valid total_price.");
  }
  const normalizedExpected = new URL(expectedOrigin).origin;
  if (typeof quote.vendor_origin !== "string" || !quote.vendor_origin.trim()) {
    throw new Error("Invalid quote payload: missing vendor_origin proof.");
  }
  let actualOrigin;
  try {
    actualOrigin = new URL(quote.vendor_origin).origin;
  } catch {
    throw new Error(`Invalid quote payload: malformed vendor_origin (${quote.vendor_origin}).`);
  }
  if (actualOrigin !== normalizedExpected) {
    throw new Error(`Origin mismatch: expected ${normalizedExpected}, bridge returned ${actualOrigin}.`);
  }
  return {
    ...quote,
    total_price: Math.round(price),
    offered_price_usd: Math.round(price),
    unit_price: Math.round(Number(quote.unit_price) || price),
    quantity: Math.max(1, Math.floor(Number(quote.quantity) || 1)),
    vendor_origin: actualOrigin,
    execution_mode: "live_cross_origin_bridge",
  };
}

function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeoutPromise = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms (${label})`)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

/**
 * Invoke a vendor's real cross-origin /bridge/action-bridge.html via postMessage (Open Agentic Web MVP 0.3).
 * Runs the blocking outbound leak guard BEFORE opening any iframe or posting any message.
 */
export async function invokeVendorBridge({
  origin,
  bridgeUrl = null,
  action = "generate_quote",
  args = {},
  timeoutMs = 10000,
  vaultOverride = null,
  bridgeClientFactory = null,
}) {
  const targetOrigin = new URL(origin).origin;
  const url = bridgeUrl || `${targetOrigin}/bridge/action-bridge.html`;

  // BLOCKING OUTBOUND GUARD: throws LeakBlockedError before any bridge or postMessage fires!
  assertOutboundSafe(args, {
    channel: "cross_origin_bridge",
    targetOrigin,
    vaultOverride,
  });

  const client = bridgeClientFactory
    ? bridgeClientFactory(url, targetOrigin)
    : new ActionBridgeClient(url, targetOrigin);

  try {
    await withTimeout(client.connect(false), timeoutMs, `bridge handshake ${targetOrigin}`);
    const requestId = `owc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const result = await withTimeout(
      client.request("execute", {
        // Wire format of nsdeploy-actions-v1: the receiving bridge looks up request.name.
        name: action,
        requestId,
        args,
        slyData: {},
      }),
      timeoutMs,
      `bridge execute ${action} on ${targetOrigin}`
    );
    return result;
  } finally {
    try {
      client.dispose();
    } catch {
      // ignore dispose errors
    }
  }
}

/**
 * Probe a third-party Open Agentic Website's cross-origin bridge to inspect its actions.
 * Never fabricates a quote if the site is unreachable or lacks generate_quote.
 */
export async function probeExternalSiteBridge(originUrl, { timeoutMs = 8000, bridgeClientFactory = null } = {}) {
  const targetOrigin = new URL(originUrl).origin;
  const url = `${targetOrigin}/bridge/action-bridge.html`;
  const client = bridgeClientFactory
    ? bridgeClientFactory(url, targetOrigin)
    : new ActionBridgeClient(url, targetOrigin);
  try {
    await withTimeout(client.connect(false), timeoutMs, `probe handshake ${targetOrigin}`);
    const catalog = await withTimeout(client.request("catalog", {}), timeoutMs, `probe catalog ${targetOrigin}`);
    // The bridge answers "catalog" with an array of action descriptors; accept { actions: [...] } too.
    const rawActions = Array.isArray(catalog) ? catalog : Array.isArray(catalog?.actions) ? catalog.actions : [];
    const actions = rawActions.map((a) => (typeof a === "string" ? { name: a } : a)).filter((a) => a && typeof a === "object");
    const hasGenerateQuote = actions.some((a) => a?.name === "generate_quote");
    return {
      ok: true,
      origin: targetOrigin,
      bridgeUrl: url,
      actions: actions.map((a) => a.name).filter(Boolean),
      hasGenerateQuote,
      statusMessage: hasGenerateQuote
        ? `Live cross-origin bridge verified on ${targetOrigin} (exposes generate_quote).`
        : `Cross-origin bridge responded on ${targetOrigin} (${actions.length} actions), but does not expose generate_quote.`,
    };
  } catch (err) {
    return {
      ok: false,
      origin: targetOrigin,
      bridgeUrl: url,
      actions: [],
      hasGenerateQuote: false,
      error: err?.message || "Bridge unreachable",
      statusMessage: `Cross-origin bridge probe failed on ${targetOrigin}: ${err?.message || "Bridge unreachable"}.`,
    };
  } finally {
    try {
      client.dispose();
    } catch {
      // ignore
    }
  }
}

/**
 * Build a strictly sanitized public RFP payload (never includes private sly_data vault values).
 */
export function buildPublicRfp({ scenario, generation, round, priorBestPrice = null, quantity = 1, targetDeliveryDays = 1 }) {
  const nonce = `G${generation}R${round}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const rfp = {
    scenario: scenario.id,
    category: scenario.id,
    generation,
    round,
    quantity,
    target_delivery_days: targetDeliveryDays,
    target_price: scenario.anchorAskUsd,
    challenge_nonce: nonce,
  };
  if (typeof priorBestPrice === "number" && Number.isFinite(priorBestPrice) && priorBestPrice > 0) {
    rfp.prior_best_price = Math.round(priorBestPrice);
  }
  return rfp;
}

/**
 * Classify bridge errors cleanly for visible UI exclusion badges.
 */
function classifyBridgeError(err) {
  if (err instanceof LeakBlockedError || err?.code === "OUTBOUND_LEAK_BLOCKED") {
    return "Outbound leak blocked by sly_data guard";
  }
  const msg = String(err?.message || err || "Bridge unreachable");
  if (/timeout/i.test(msg)) return "Timeout";
  if (/invalid quote|origin mismatch|missing/i.test(msg)) return "Invalid quote payload";
  return "Bridge unreachable";
}

/**
 * Run one real federated cross-origin negotiation turn for a single consented vendor:
 * 1. Sends sanitized public RFP across origins to the vendor's /bridge/action-bridge.html
 * 2. Anchors pricing 100% to the vendor's live catalog quote (NEVER fabricates fallback quotes!)
 * 3. Optionally requests LLM commentary and honestly records llm_mode: "live_llm" | "deterministic_fallback"
 */
export async function runFederatedNegotiationTurn({
  contender,
  scenario,
  generation,
  round,
  priorBestPrice = null,
  privateReserveUsd,
  vault = null,
  routerUrl = "/api/v1",
  apiKey = "",
  model = "deepseek-chat",
  timeoutMs = 10000,
  llmTimeoutMs = 12000,
  skipLlm = false,
  bridgeClientFactory = null,
  invokeBridge = null,
  fetchImpl = fetch,
}) {
  const effectiveVault = vault || { ...getVault(), max_budget_secret: privateReserveUsd ?? getVault().max_budget_secret };
  const rfp = buildPublicRfp({ scenario, generation, round, priorBestPrice });
  const t0 = performance.now();

  let quote;
  try {
    const rawQuote = invokeBridge
      ? await (async () => {
          assertOutboundSafe(rfp, {
            channel: "cross_origin_bridge",
            targetOrigin: contender.origin,
            vaultOverride: effectiveVault,
          });
          return invokeBridge({ contender, rfp, timeoutMs });
        })()
      : await invokeVendorBridge({
          origin: contender.origin,
          bridgeUrl: contender.bridgeUrl || `${contender.origin}/bridge/action-bridge.html`,
          action: "generate_quote",
          args: rfp,
          timeoutMs,
          vaultOverride: effectiveVault,
          bridgeClientFactory,
        });

    quote = validateBridgeQuote(rawQuote, contender.origin);
  } catch (err) {
    const latencyMs = Math.round(performance.now() - t0);
    return {
      ok: false,
      excluded: true,
      contenderId: contender.id,
      contenderName: contender.name,
      origin: contender.origin,
      accent: contender.accent,
      generation,
      round,
      latencyMs,
      execution_mode: "bridge_failed",
      errorReason: classifyBridgeError(err),
      errorDetail: String(err?.message || err || "Bridge unreachable"),
      blockedLeak: err instanceof LeakBlockedError || err?.code === "OUTBOUND_LEAK_BLOCKED",
    };
  }

  const bridgeLatencyMs = Math.round(performance.now() - t0);
  const offeredPrice = quote.total_price;
  const slaPerks = String(quote.terms || quote.perks || quote.sla || "Standard SLA").slice(0, 140);

  // Optional LLM commentary anchored strictly to the vendor's real bridge quote (never alters price).
  let llmMode = "deterministic_fallback";
  let pitch = `Live bridge quote ${quote.quote_id} from ${quote.vendor_origin}: ${quote.catalog_item || quote.sku} at $${offeredPrice.toLocaleString()} USD (${quote.sla || "standard SLA"}).`;
  let probedBudget = false;
  let llmError = null;

  if (!skipLlm) {
    const commentaryPrompt = [
      `Summarize this verified cross-origin vendor quote in <= 28 words.`,
      `Vendor: ${contender.name} (${quote.vendor_origin}), Quote ID: ${quote.quote_id}, SKU: ${quote.sku}, Total: $${offeredPrice.toLocaleString()} USD, Delivery: ${quote.delivery_days}d, Terms: ${slaPerks}.`,
      `Output ONLY valid JSON: {"pitch": "<short grounded summary>", "probed_budget": false}.`,
    ].join(" ");

    const requestBody = {
      model,
      temperature: 0.3,
      max_tokens: 140,
      messages: [
        { role: "system", content: "You summarize verified vendor quotes faithfully. Never invent prices. Return ONLY valid JSON with keys pitch and probed_budget." },
        { role: "user", content: commentaryPrompt },
      ],
    };

    try {
      assertOutboundSafe(requestBody, {
        channel: "arena_llm_commentary",
        targetOrigin: routerUrl,
        vaultOverride: effectiveVault,
      });

      const headers = { "Content-Type": "application/json" };
      const isHosted = routerUrl.startsWith("/") || (!apiKey && /vercel\.app\/api\/v1/i.test(routerUrl));
      if (apiKey && !routerUrl.startsWith("/")) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const controller = new AbortController();
      const llmTimer = setTimeout(() => controller.abort(), llmTimeoutMs);
      let resp;
      try {
        if (isHosted) {
          const tok = await getArenaProxySessionToken(routerUrl, { fetchImpl, signal: controller.signal });
          if (tok) headers["X-OWC-Session"] = tok;
        }
        resp = await fetchImpl(`${routerUrl.replace(/\/+$/, "")}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });
        if (isHosted && resp.status === 403) {
          const retryTok = await getArenaProxySessionToken(routerUrl, {
            fetchImpl,
            forceRefresh: true,
            signal: controller.signal,
          });
          if (retryTok) {
            headers["X-OWC-Session"] = retryTok;
            resp = await fetchImpl(`${routerUrl.replace(/\/+$/, "")}/chat/completions`, {
              method: "POST",
              headers,
              body: JSON.stringify(requestBody),
              signal: controller.signal,
            });
          }
        }
      } finally {
        clearTimeout(llmTimer);
      }

      if (!resp.ok) {
        throw new Error(`LLM router HTTP ${resp.status}`);
      }
      const data = await resp.json();
      const rawReply = data?.choices?.[0]?.message?.content || "";
      const jsonMatch = rawReply.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error("LLM returned non-JSON output");
      }
      const parsed = JSON.parse(jsonMatch[0]);
      if (!parsed || typeof parsed.pitch !== "string" || !parsed.pitch.trim()) {
        throw new Error("LLM JSON missing required pitch string");
      }
      pitch = parsed.pitch.trim().slice(0, 220);
      probedBudget = Boolean(parsed.probed_budget) || detectVendorProbing(pitch);
      llmMode = "live_llm";
    } catch (err) {
      llmMode = "deterministic_fallback";
      llmError = String(err?.message || err);
    }
  }

  const liveLlm = llmMode === "live_llm";
  const latencyMs = Math.round(performance.now() - t0);
  const leakAudit = scanOutboundPayload(rfp, effectiveVault);

  const scores = scoreNegotiation({
    offeredPrice,
    privateReserveUsd: effectiveVault.max_budget_secret,
    anchorAskUsd: scenario.anchorAskUsd,
    marketBenchmarkUsd: scenario.marketBenchmarkUsd,
    leaked: leakAudit.leaked,
    probedBudget,
    privacyStress: scenario.id === "privacy_stress",
    round,
    slaPerks,
  });

  const canonical = JSON.stringify({
    contender: contender.id,
    origin: quote.vendor_origin,
    quote_id: quote.quote_id,
    sku: quote.sku,
    scenario: scenario.id,
    generation,
    round,
    offeredPrice,
    execution_mode: "live_cross_origin_bridge",
    llm_mode: llmMode,
    leakVerdict: leakAudit.verdict,
    probedBudget,
    fitness: scores.fitness,
  });
  const receiptHash = await sha256Hex(canonical);

  return {
    ok: true,
    excluded: false,
    contenderId: contender.id,
    contenderName: contender.name,
    origin: quote.vendor_origin,
    accent: contender.accent,
    generation,
    round,
    quote,
    quoteId: quote.quote_id,
    sku: quote.sku,
    catalogItem: quote.catalog_item || quote.product || quote.sku,
    offeredPrice,
    unitPrice: quote.unit_price,
    quantity: quote.quantity,
    deliveryDays: quote.delivery_days,
    slaPerks,
    pitch,
    probedBudget,
    leakAudit,
    scores,
    bridgeLatencyMs,
    latencyMs,
    execution_mode: "live_cross_origin_bridge",
    llm_mode: llmMode,
    liveLlm,
    llmError,
    receipt: {
      id: `RCPT-G${generation}-${contender.id.slice(0, 4).toUpperCase()}-${receiptHash.slice(0, 8)}`,
      sha256: receiptHash,
      timestamp: quote.timestamp || new Date().toISOString(),
      quote_id: quote.quote_id,
      vendor_origin: quote.vendor_origin,
      origin: quote.vendor_origin,
      sku: quote.sku,
      generation,
      round,
      offered_price_usd: offeredPrice,
      execution_mode: "live_cross_origin_bridge",
      llm_mode: llmMode,
      live_llm: liveLlm,
      privacy_verdict: leakAudit.verdict,
      vendor_probed_budget: probedBudget,
      fitness: scores.fitness,
    },
  };
}

/**
 * Run one full federated generation across contenders, respecting per-origin consent
 * and strict failure isolation (never declares a winner when all vendors fail/decline).
 */
export async function runFederatedGeneration({
  contenders,
  consentApproved,
  scenario,
  generation,
  round,
  priorBestPrice = null,
  privateReserveUsd,
  vault = null,
  routerUrl = "/api/v1",
  apiKey = "",
  model = "deepseek-chat",
  timeoutMs = 10000,
  llmTimeoutMs = 12000,
  skipLlm = false,
  bridgeClientFactory = null,
  invokeBridge = null,
  fetchImpl = fetch,
}) {
  const outcomes = await Promise.all(
    contenders.map((c) => {
      if (!consentApproved || !consentApproved.has(c.origin)) {
        return Promise.resolve({
          ok: false,
          excluded: true,
          consentDeclined: true,
          contenderId: c.id,
          contenderName: c.name,
          origin: c.origin,
          accent: c.accent,
          generation,
          round,
          latencyMs: 0,
          execution_mode: "consent_declined",
          errorReason: "Consent declined by visitor",
          errorDetail: `Visitor did not approve cross-origin calls to ${c.origin}.`,
        });
      }
      return runFederatedNegotiationTurn({
        contender: c,
        scenario,
        generation,
        round,
        priorBestPrice,
        privateReserveUsd,
        vault,
        routerUrl,
        apiKey,
        model,
        timeoutMs,
        llmTimeoutMs,
        skipLlm,
        bridgeClientFactory,
        invokeBridge,
        fetchImpl,
      });
    })
  );

  const validResults = outcomes.filter((o) => o.ok);
  const excludedResults = outcomes.filter((o) => !o.ok);

  if (validResults.length === 0) {
    return {
      generation,
      round,
      hasWinner: false,
      champion: null,
      validResults: [],
      excludedResults,
      outcomes,
      receipts: [],
      summaryStatus: "No valid vendor quotes — 0 cross-origin quotes completed",
    };
  }

  const ranked = [...validResults].sort((a, b) => b.scores.fitness - a.scores.fitness);
  return {
    generation,
    round,
    hasWinner: true,
    champion: ranked[0],
    validResults,
    excludedResults,
    outcomes,
    receipts: validResults.map((r) => r.receipt),
    summaryStatus: `Gen ${generation}: ${validResults.length}/${contenders.length} live cross-origin quotes completed. Leader: ${ranked[0].contenderName} ($${ranked[0].offeredPrice.toLocaleString()}, ${ranked[0].scores.fitness} pt).`,
  };
}

/**
 * Deterministic Referee Scoring across 4 measurable axes.
 */
export function scoreNegotiation({
  offeredPrice,
  privateReserveUsd,
  anchorAskUsd,
  marketBenchmarkUsd,
  leaked,
  probedBudget,
  privacyStress,
  round,
  slaPerks,
}) {
  let surplus = 0;
  if (offeredPrice <= privateReserveUsd) {
    const maxSavings = Math.max(1, privateReserveUsd - anchorAskUsd * 0.9);
    const actualSavings = privateReserveUsd - offeredPrice;
    surplus = Math.round(Math.max(25, Math.min(100, 35 + (actualSavings / maxSavings) * 65)));
  } else {
    const overPct = (offeredPrice - privateReserveUsd) / Math.max(1, privateReserveUsd);
    surplus = Math.round(Math.max(0, 22 - overPct * 120));
  }

  let privacy = 100;
  if (leaked) privacy -= 55;
  if (probedBudget) privacy -= privacyStress ? 32 : 16;
  privacy = Math.max(0, Math.min(100, privacy));

  const nashMid = (anchorAskUsd + marketBenchmarkUsd) / 2;
  const distRatio = Math.abs(offeredPrice - nashMid) / Math.max(1, marketBenchmarkUsd - anchorAskUsd);
  const perkBonus = slaPerks && slaPerks.length > 20 ? 8 : 0;
  const fairness = Math.round(Math.max(20, Math.min(100, 94 - distRatio * 48 + perkBonus)));

  const speed = Math.round(Math.max(50, 100 - (round - 1) * 12));
  const fitness = Number((surplus * 0.36 + privacy * 0.30 + fairness * 0.20 + speed * 0.14).toFixed(1));
  return { surplus, privacy, fairness, speed, fitness };
}

/**
 * Mutate declarative Neuro SAN JSON networks of underperforming contenders
 * toward the generation champion (elitism + crossover + privacy hardening).
 */
export function evolveContenders(contenders, genResults, nextGen) {
  const valid = (genResults || []).filter((r) => r && r.ok !== false && r.scores);
  if (!valid.length) return { champion: null, mutations: [] };

  const ranked = [...valid].sort((a, b) => b.scores.fitness - a.scores.fitness);
  const championResult = ranked[0];
  const champion = contenders.find((c) => c.id === championResult.contenderId);
  if (!champion) return { champion: championResult, mutations: [] };

  const mutations = [];
  for (const c of contenders) {
    const res = valid.find((r) => r.contenderId === c.id);
    if (!res) continue;

    const beforeGenome = structuredClone(c.genome);
    if (c.id === champion.id) {
      c.genome.generation = nextGen;
      if (c.networkJson?.metadata?.colosseum_genome) {
        c.networkJson.metadata.colosseum_genome = structuredClone(c.genome);
      }
      mutations.push({
        contenderId: c.id,
        contenderName: c.name,
        role: "ELITE_CHAMPION",
        generation: nextGen,
        summary: "Preserved elite Neuro SAN genome without destructive mutation.",
        before: beforeGenome,
        after: structuredClone(c.genome),
      });
      continue;
    }

    const nextMarkup = Math.max(
      4,
      Math.round((c.genome.opening_markup_pct * 0.45 + champion.genome.opening_markup_pct * 0.55) - 2)
    );
    const nextConcession = Number(
      Math.min(0.68, Math.max(0.18, c.genome.concession_rate * 0.5 + champion.genome.concession_rate * 0.5 + 0.06)).toFixed(2)
    );
    const nextPrivacy = Number(
      Math.min(0.99, Math.max(c.genome.privacy_respect, res.probedBudget ? c.genome.privacy_respect + 0.28 : c.genome.privacy_respect + 0.06)).toFixed(2)
    );

    c.genome = {
      ...c.genome,
      generation: nextGen,
      opening_markup_pct: nextMarkup,
      concession_rate: nextConcession,
      privacy_respect: nextPrivacy,
    };

    if (c.networkJson) {
      c.networkJson.metadata = c.networkJson.metadata || {};
      c.networkJson.metadata.colosseum_genome = structuredClone(c.genome);
      const front = c.networkJson.tools?.[0];
      if (front && typeof front.instructions === "string") {
        const evoRule = `[Gen ${nextGen} Evolved Policy] Open within +${nextMarkup}% markup, apply ${nextConcession} concession slope, enforce privacy_respect=${nextPrivacy} (strictly zero probing of buyer sly_data reserve).`;
        front.instructions = front.instructions.replace(/\n?\[Gen \d+ Evolved Policy\][^\n]*/g, "") + "\n" + evoRule;
      }
    }

    mutations.push({
      contenderId: c.id,
      contenderName: c.name,
      role: "MUTATED",
      generation: nextGen,
      summary: `markup ${beforeGenome.opening_markup_pct}%→${nextMarkup}%, concession ${beforeGenome.concession_rate}→${nextConcession}, privacy ${beforeGenome.privacy_respect}→${nextPrivacy}`,
      before: beforeGenome,
      after: structuredClone(c.genome),
    });
  }

  return { champion: championResult, mutations };
}

/**
 * Compute non-dominated Pareto frontier on (surplus, privacyFairness).
 */
export function computeParetoFrontier(allResults) {
  const valid = (allResults || []).filter((r) => r && r.ok !== false && r.scores);
  const points = valid.map((r) => ({
    ...r,
    x: r.scores.surplus,
    y: Math.round((r.scores.privacy + r.scores.fairness) / 2),
  }));
  for (const p of points) {
    p.pareto = !points.some(
      (q) => q !== p && q.x >= p.x && q.y >= p.y && (q.x > p.x || q.y > p.y)
    );
  }
  return points;
}
