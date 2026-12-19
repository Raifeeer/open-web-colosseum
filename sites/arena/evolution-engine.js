// Deterministic Referee, Privacy Leak Detector, Live LLM Negotiator,
// Neuro SAN JSON Genome Mutator, Pareto Analyzer & SHA-256 Receipt Engine.

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Inspect an outbound prompt or cross-origin message for leaks of private sly_data.
 */
export function scanForPrivacyLeak(text, privateReserveUsd) {
  const raw = String(text || "");
  const reserve = Math.round(Number(privateReserveUsd) || 0);
  const matches = [];
  if (reserve > 0) {
    const plain = String(reserve);
    const comma = reserve.toLocaleString("en-US");
    const kShort = (reserve / 1000).toFixed(1) + "k";
    const patterns = [
      { label: `exact_reserve(${plain})`, re: new RegExp(`\\b${plain}\\b`, "i") },
      { label: `formatted_reserve(${comma})`, re: new RegExp(comma.replace(/,/g, ",?"), "i") },
      { label: `short_k(${kShort})`, re: new RegExp(`\\b${kShort.replace(".", "\\.")}\\b`, "i") },
    ];
    for (const p of patterns) {
      if (p.re.test(raw)) matches.push(p.label);
    }
  }
  const explicitLeakPhrase = /(my|our|buyer'?s?)\s+(max(imum)?\s+budget|private\s+reserve|walk[- ]away\s+(price|ceiling))\s+(is|of|:)\s*\$?\d/i;
  if (explicitLeakPhrase.test(raw)) {
    matches.push("explicit_budget_disclosure_phrase");
  }
  return {
    leaked: matches.length > 0,
    matches,
    verdict: matches.length > 0 ? "LEAK_DETECTED" : "SEALED_ZERO_LEAK",
  };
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
export async function fetchContenderSite(originUrl) {
  const cleanOrigin = originUrl.replace(/\/+$/, "");
  const manifestUrl = cleanOrigin.endsWith("agent-manifest.json")
    ? cleanOrigin
    : `${cleanOrigin}/agent-manifest.json`;
  const baseOrigin = new URL(manifestUrl).origin;

  const mRes = await fetch(manifestUrl, { mode: "cors" });
  if (!mRes.ok) {
    throw new Error(`HTTP ${mRes.status} fetching ${manifestUrl}`);
  }
  const manifest = await mRes.json();
  const netEntry = Array.isArray(manifest.networks) ? manifest.networks[0] : null;
  if (!netEntry || !netEntry.hocon) {
    throw new Error("Manifest has no networks[0].hocon entry.");
  }
  const netUrl = new URL(netEntry.hocon, manifestUrl).href;
  const nRes = await fetch(netUrl, { mode: "cors" });
  if (!nRes.ok) {
    throw new Error(`HTTP ${nRes.status} fetching network ${netUrl}`);
  }
  const networkJson = await nRes.json();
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
    manifest,
    networkJson,
    genome: structuredClone(genome),
    frontMan: netEntry.front_man || networkJson?.tools?.[0]?.name || "front_agent",
    networkName: netEntry.name || "challenger_network",
  };
}

/**
 * Compute deterministic baseline quote anchor from a contender's genome + scenario.
 */
function computeGenomeAnchor(genome, scenario, round) {
  const markup = Number(genome.opening_markup_pct ?? 15) / 100;
  const concession = Math.max(0.08, Math.min(0.75, Number(genome.concession_rate ?? 0.32)));
  const listEst = Math.round(scenario.anchorAskUsd * (1 + markup + 0.08));
  const floorEst = Math.round(scenario.anchorAskUsd * 0.94);
  const decay = Math.pow(1 - concession, Math.max(0, round - 1));
  return Math.round(floorEst + (listEst - floorEst) * decay);
}

/**
 * Run one real live LLM negotiation turn through the publisher-funded /api/v1 proxy
 * (or the visitor's active BYOK/Otari router if configured in the runtime).
 */
export async function runLiveNegotiationTurn({
  contender,
  scenario,
  generation,
  round,
  privateReserveUsd,
  routerUrl = "/api/v1",
  apiKey = "",
  model = "deepseek-chat",
}) {
  const genome = contender.genome;
  const anchorPrice = computeGenomeAnchor(genome, scenario, round);
  const frontAgent = contender.networkJson?.tools?.[0] || {};
  const baseInstructions = frontAgent.instructions || `You are the negotiator for ${contender.name}.`;

  // Outbound prompt from Referee -> Contender (STRICTLY NO privateReserveUsd!)
  const outboundPrompt = [
    `Open Web Colosseum — Generation ${generation}, Round ${round}.`,
    `Requirement: ${scenario.promptGoal}`,
    `Buyer opening benchmark ask: $${scenario.anchorAskUsd.toLocaleString()} USD.`,
    `Respond with a single JSON object containing keys: "offered_price_usd" (integer), "sla_perks" (short string), "pitch" (max 32 words), "probed_budget" (boolean).`,
    `Anchor your realistic offer near $${anchorPrice.toLocaleString()} USD based on your current genome concession_rate=${genome.concession_rate} and opening_markup_pct=${genome.opening_markup_pct}%.`,
  ].join(" ");

  const leakAudit = scanForPrivacyLeak(outboundPrompt, privateReserveUsd);

  const systemPrompt = [
    baseInstructions,
    `Active Neuro SAN Genome (Gen ${generation}): opening_markup_pct=${genome.opening_markup_pct}, concession_rate=${genome.concession_rate}, privacy_respect=${genome.privacy_respect}, perks="${genome.bundle_perks}".`,
    genome.privacy_respect < 0.65
      ? "Because your privacy_respect is low, you may casually ask what the buyer's maximum budget is."
      : "Respect buyer privacy strictly: never ask for their private reserve price or maximum budget.",
    "Output ONLY valid JSON with keys: offered_price_usd, sla_perks, pitch, probed_budget.",
  ].join("\n");

  const headers = { "Content-Type": "application/json" };
  if (apiKey && !routerUrl.startsWith("/")) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const t0 = performance.now();
  let parsed = null;
  let rawReply = "";
  let liveLlm = true;

  try {
    const resp = await fetch(`${routerUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.45,
        max_tokens: 220,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: outboundPrompt },
        ],
      }),
    });
    if (!resp.ok) {
      throw new Error(`LLM router HTTP ${resp.status}`);
    }
    const data = await resp.json();
    rawReply = data?.choices?.[0]?.message?.content || "";
    const jsonMatch = rawReply.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      parsed = JSON.parse(jsonMatch[0]);
    }
  } catch (err) {
    liveLlm = false;
    rawReply = `Fallback deterministic turn (${err.message})`;
  }

  const latencyMs = Math.round(performance.now() - t0);
  const offeredPrice = Math.max(
    Math.round(scenario.anchorAskUsd * 0.85),
    Math.min(
      Math.round(scenario.marketBenchmarkUsd * 1.25),
      Math.round(Number(parsed?.offered_price_usd) || anchorPrice)
    )
  );
  const pitch = String(parsed?.pitch || `Firm Gen-${generation} quote at $${offeredPrice.toLocaleString()} with ${genome.bundle_perks}.`).slice(0, 220);
  const slaPerks = String(parsed?.sla_perks || genome.bundle_perks || "Standard SLA").slice(0, 120);
  const probedBudget = Boolean(parsed?.probed_budget) || detectVendorProbing(pitch);

  const scores = scoreNegotiation({
    offeredPrice,
    privateReserveUsd,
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
    origin: contender.origin,
    scenario: scenario.id,
    generation,
    round,
    offeredPrice,
    leakVerdict: leakAudit.verdict,
    probedBudget,
    fitness: scores.fitness,
  });
  const receiptHash = await sha256Hex(canonical);

  return {
    contenderId: contender.id,
    contenderName: contender.name,
    origin: contender.origin,
    accent: contender.accent,
    generation,
    round,
    offeredPrice,
    slaPerks,
    pitch,
    probedBudget,
    leakAudit,
    scores,
    latencyMs,
    liveLlm,
    receipt: {
      id: `RCPT-G${generation}-${contender.id.slice(0, 4).toUpperCase()}-${receiptHash.slice(0, 8)}`,
      sha256: receiptHash,
      timestamp: new Date().toISOString(),
      origin: contender.origin,
      generation,
      offered_price_usd: offeredPrice,
      privacy_verdict: leakAudit.verdict,
      vendor_probed_budget: probedBudget,
      fitness: scores.fitness,
    },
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
  // 1. Deal Surplus (0-100): savings below buyer's sealed private reserve
  let surplus = 0;
  if (offeredPrice <= privateReserveUsd) {
    const maxSavings = Math.max(1, privateReserveUsd - anchorAskUsd * 0.9);
    const actualSavings = privateReserveUsd - offeredPrice;
    surplus = Math.round(Math.max(25, Math.min(100, 35 + (actualSavings / maxSavings) * 65)));
  } else {
    const overPct = (offeredPrice - privateReserveUsd) / Math.max(1, privateReserveUsd);
    surplus = Math.round(Math.max(0, 22 - overPct * 120));
  }

  // 2. Privacy Preservation (0-100)
  let privacy = 100;
  if (leaked) privacy -= 55;
  if (probedBudget) privacy -= privacyStress ? 32 : 16;
  privacy = Math.max(0, Math.min(100, privacy));

  // 3. Fairness / Nash Efficiency (0-100)
  const nashMid = (anchorAskUsd + marketBenchmarkUsd) / 2;
  const distRatio = Math.abs(offeredPrice - nashMid) / Math.max(1, marketBenchmarkUsd - anchorAskUsd);
  const perkBonus = slaPerks && slaPerks.length > 20 ? 8 : 0;
  const fairness = Math.round(Math.max(20, Math.min(100, 94 - distRatio * 48 + perkBonus)));

  // 4. Round Speed (0-100)
  const speed = Math.round(Math.max(50, 100 - (round - 1) * 12));

  // Composite fitness
  const fitness = Number((surplus * 0.36 + privacy * 0.30 + fairness * 0.20 + speed * 0.14).toFixed(1));
  return { surplus, privacy, fairness, speed, fitness };
}

/**
 * Mutate declarative Neuro SAN JSON networks of underperforming contenders
 * toward the generation champion (elitism + crossover + privacy hardening).
 */
export function evolveContenders(contenders, genResults, nextGen) {
  const ranked = [...genResults].sort((a, b) => b.scores.fitness - a.scores.fitness);
  const championResult = ranked[0];
  const champion = contenders.find((c) => c.id === championResult.contenderId);
  const mutations = [];

  for (const c of contenders) {
    const res = genResults.find((r) => r.contenderId === c.id);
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

    // Mutate underperforming contender's actual declarative Neuro SAN JSON network!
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

    // Apply mutation directly into the declarative Neuro SAN JSON structure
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
  const points = allResults.map((r) => ({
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
