import { DEFAULT_CONTENDERS, SCENARIOS } from "./config.js";
import { escapeHtml, safeHttpUrl, safeAccentColor, safeOriginHost } from "./sanitize.js";
import {
  getVault,
  setVault,
  getBlockedEvents,
  getBlockedLeakCount,
  clearBlockedEvents,
  subscribeOutboundGuard,
  scanOutboundPayload,
} from "./outbound-guard.js";
import {
  fetchContenderSite,
  probeExternalSiteBridge,
  runFederatedGeneration,
  evolveContenders,
  computeParetoFrontier,
} from "./evolution-engine.js";

export class ArenaApp {
  static state = {
    scenarioId: "compute_cluster",
    privateReserveUsd: SCENARIOS.compute_cluster.defaultReserveUsd,
    contenders: [],
    consentApproved: new Set(),
    consentDeclined: new Set(),
    activePackets: [],
    allResults: [],
    excludedEvents: [],
    generationSummaries: [],
    mutations: [],
    receipts: [],
    settledContracts: [],
    leakCount: 0,
    running: false,
    statusText: "Ready. Click Run 3-Generation Bout to review per-origin consent and invoke live cross-origin vendor bridges.",
  };

  static async init() {
    setVault({ max_budget_secret: ArenaApp.state.privateReserveUsd });
    subscribeOutboundGuard(() => {
      ArenaApp.state.leakCount = getBlockedLeakCount();
      ArenaApp.renderVaultStatus();
      ArenaApp.renderBoutFeed();
    });
    ArenaApp.bindControls();
    ArenaApp.renderScenarioCards();
    ArenaApp.syncReserveInput();
    ArenaApp.seedDefaultContenders();
    ArenaApp.renderAll();
  }

  static bindControls() {
    document.getElementById("btn-launch-bout")?.addEventListener("click", () => ArenaApp.runFullEvolutionBout(3));
    document.getElementById("btn-revoke-consent")?.addEventListener("click", () => ArenaApp.revokeConsent());
    document.getElementById("btn-reset-arena")?.addEventListener("click", () => ArenaApp.resetArena());
    document.getElementById("btn-export-network")?.addEventListener("click", () => ArenaApp.exportWinningNetwork());
    document.getElementById("btn-export-receipts")?.addEventListener("click", () => ArenaApp.exportReceipts());
    document.getElementById("btn-challenge-site")?.addEventListener("click", () => ArenaApp.challengeExternalSite());

    const reserveInput = document.getElementById("reserve-input");
    reserveInput?.addEventListener("input", () => {
      const val = Math.max(500, Math.round(Number(reserveInput.value) || 0));
      ArenaApp.state.privateReserveUsd = val;
      setVault({ max_budget_secret: val });
      ArenaApp.renderVaultStatus();
      ArenaApp.renderArenaRing();
    });

    const emailInput = document.getElementById("vault-email-input");
    emailInput?.addEventListener("input", () => {
      setVault({ buyer_email: emailInput.value });
    });

    const codeInput = document.getElementById("vault-code-input");
    codeInput?.addEventListener("input", () => {
      setVault({ internal_account_code: codeInput.value });
    });
  }

  static revokeConsent() {
    if (ArenaApp.state.running) return;
    ArenaApp.state.consentApproved.clear();
    ArenaApp.state.consentDeclined.clear();
    ArenaApp.state.statusText = "Per-origin consent revoked for this session. Future cross-origin calls will ask again.";
    ArenaApp.renderAll();
  }

  /**
   * Real visible Per-Origin Consent Modal.
   * Never auto-approves; requires explicit visitor click on "Approve Selected & Continue".
   * Returns a Set of approved origins, or null if cancelled.
   */
  static requestOriginConsent(targets, rfpSummaryText) {
    const dialog = document.getElementById("consent-modal");
    const listEl = document.getElementById("consent-origin-list");
    const fieldsEl = document.getElementById("consent-rfp-fields");
    const approveBtn = document.getElementById("consent-approve-btn");
    const cancelBtn = document.getElementById("consent-cancel-btn");

    if (!dialog || !listEl || !approveBtn || !cancelBtn) {
      return Promise.resolve(null);
    }

    if (fieldsEl) {
      fieldsEl.textContent = rfpSummaryText || "scenario, category, quantity, target_delivery_days, generation, round, target_price, prior_best_price, challenge_nonce";
    }

    listEl.innerHTML = targets.map((t, idx) => {
      const checked = !ArenaApp.state.consentDeclined.has(t.origin);
      return `
        <label class="consent-origin-row">
          <input type="checkbox" data-origin-index="${idx}" ${checked ? "checked" : ""} />
          <div class="consent-origin-meta">
            <strong>${escapeHtml(t.name)}</strong>
            <span class="consent-origin-url">${escapeHtml(t.origin)}/bridge/action-bridge.html</span>
          </div>
        </label>
      `;
    }).join("");

    return new Promise((resolve) => {
      const cleanup = () => {
        approveBtn.onclick = null;
        cancelBtn.onclick = null;
        dialog.oncancel = null;
        if (dialog.open) dialog.close();
      };

      approveBtn.onclick = () => {
        const approved = new Set();
        const checkboxes = listEl.querySelectorAll('input[type="checkbox"]');
        checkboxes.forEach((cb) => {
          const idx = Number(cb.dataset.originIndex);
          const target = targets[idx];
          if (!target) return;
          if (cb.checked) {
            approved.add(target.origin);
            ArenaApp.state.consentApproved.add(target.origin);
            ArenaApp.state.consentDeclined.delete(target.origin);
          } else {
            ArenaApp.state.consentApproved.delete(target.origin);
            ArenaApp.state.consentDeclined.add(target.origin);
          }
        });
        cleanup();
        resolve(approved);
      };

      const onCancel = (ev) => {
        if (ev) ev.preventDefault();
        cleanup();
        resolve(null);
      };
      cancelBtn.onclick = () => onCancel();
      dialog.oncancel = onCancel;
      dialog.showModal();
    });
  }

  static renderScenarioCards() {
    const container = document.getElementById("preset-bar");
    if (!container) return;
    container.innerHTML = Object.values(SCENARIOS).map((s) => `
      <button class="preset-btn ${s.id === ArenaApp.state.scenarioId ? "active" : ""}" data-scenario="${escapeHtml(s.id)}">
        <span class="preset-title">${escapeHtml(s.title)}</span>
        <span class="preset-badge">${escapeHtml(s.badge)}</span>
      </button>
    `).join("");

    container.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (ArenaApp.state.running) return;
        const id = btn.dataset.scenario;
        ArenaApp.state.scenarioId = id;
        ArenaApp.state.privateReserveUsd = SCENARIOS[id].defaultReserveUsd;
        setVault({ max_budget_secret: ArenaApp.state.privateReserveUsd });
        ArenaApp.syncReserveInput();
        ArenaApp.renderScenarioCards();
        ArenaApp.renderVaultStatus();
        ArenaApp.renderArenaRing();
      });
    });
  }

  static syncReserveInput() {
    const el = document.getElementById("reserve-input");
    if (el) el.value = String(ArenaApp.state.privateReserveUsd);
  }

  static seedDefaultContenders() {
    ArenaApp.state.contenders = DEFAULT_CONTENDERS.map((def) => ({
      ...def,
      online: null,
      bridgeUrl: `${def.origin}/bridge/action-bridge.html`,
      genome: {
        contender_id: def.id,
        archetype: def.archetype,
        generation: 0,
        opening_markup_pct: 16,
        concession_rate: 0.30,
        privacy_respect: 0.85,
        bundle_perks: "Standard SLA",
      },
      networkJson: null,
      latestOffer: null,
      latestFitness: null,
      latestError: null,
    }));
  }

  static async discoverApprovedContenders() {
    for (const c of ArenaApp.state.contenders) {
      if (!ArenaApp.state.consentApproved.has(c.origin)) {
        c.online = false;
        c.latestError = "Consent declined by visitor";
        continue;
      }
      try {
        const fetched = await fetchContenderSite(c.origin);
        Object.assign(c, fetched, { online: true, latestError: null });
      } catch (err) {
        c.online = false;
        c.latestError = err?.message || "Manifest unreachable";
      }
    }
    ArenaApp.renderAll();
  }

  static async resetArena() {
    if (ArenaApp.state.running) return;
    ArenaApp.state.allResults = [];
    ArenaApp.state.excludedEvents = [];
    ArenaApp.state.generationSummaries = [];
    ArenaApp.state.mutations = [];
    ArenaApp.state.receipts = [];
    ArenaApp.state.consentApproved.clear();
    ArenaApp.state.consentDeclined.clear();
    clearBlockedEvents();
    ArenaApp.state.leakCount = 0;
    ArenaApp.state.statusText = "Arena reset. Per-origin consent cleared. Ready for a new federated bout.";
    ArenaApp.seedDefaultContenders();
    ArenaApp.renderAll();
  }

  static async challengeExternalSite() {
    const input = document.getElementById("challenge-url-input");
    const statusEl = document.getElementById("challenge-status");
    const rawUrl = (input?.value || "").trim();
    if (!rawUrl) {
      if (statusEl) statusEl.textContent = "Enter any Open Agentic Web site URL (e.g. http://127.0.0.1:4103 or https://example.vercel.app).";
      return;
    }
    const url = safeHttpUrl(rawUrl);
    if (!url) {
      if (statusEl) statusEl.textContent = "Invalid URL. Only http:// and https:// site origins are allowed.";
      return;
    }
    const origin = new URL(url).origin;

    // Require explicit per-origin consent BEFORE contacting external site
    if (!ArenaApp.state.consentApproved.has(origin)) {
      const approved = await ArenaApp.requestOriginConsent(
        [{ name: `External Challenger (${safeOriginHost(origin)})`, origin }],
        "GET /agent-manifest.json, GET network JSON, cross-origin bridge catalog probe (zero sly_data)"
      );
      if (!approved || !approved.has(origin)) {
        if (statusEl) statusEl.innerHTML = `<span class="warn-pill">CONSENT DECLINED</span> Did not contact ${escapeHtml(origin)}.`;
        return;
      }
    }

    if (statusEl) statusEl.textContent = `Fetching agent-manifest.json & probing cross-origin bridge on ${origin}...`;
    try {
      const fetched = await fetchContenderSite(url);
      const probe = await probeExternalSiteBridge(fetched.origin, { timeoutMs: 8000 });
      const id = `challenger_${fetched.networkName}`;
      const existingIdx = ArenaApp.state.contenders.findIndex((c) => c.origin === fetched.origin);
      const challenger = {
        id: existingIdx >= 0 ? ArenaApp.state.contenders[existingIdx].id : id,
        name: fetched.manifest.brand?.split("—")[0]?.trim() || fetched.networkName,
        origin: fetched.origin,
        networkName: fetched.networkName,
        accent: "#1E6B4B",
        archetype: probe.hasGenerateQuote ? "External Bridge Challenger" : "External Site (No generate_quote)",
        slot: { x: 400, y: 54 },
        ...fetched,
        online: probe.ok && probe.hasGenerateQuote,
        latestOffer: null,
        latestFitness: null,
        latestError: probe.hasGenerateQuote ? null : probe.statusMessage,
      };
      if (existingIdx >= 0) {
        ArenaApp.state.contenders[existingIdx] = {
          ...ArenaApp.state.contenders[existingIdx],
          ...challenger,
          slot: ArenaApp.state.contenders[existingIdx].slot,
        };
      } else {
        ArenaApp.state.contenders.push(challenger);
      }
      if (statusEl) {
        const badge = probe.hasGenerateQuote
          ? '<span class="ok-pill">BRIDGE OK</span>'
          : '<span class="warn-pill">NO QUOTE ACTION</span>';
        statusEl.innerHTML = `${badge} <strong>${escapeHtml(challenger.name)}</strong> (${escapeHtml(fetched.networkName)}): ${escapeHtml(probe.statusMessage)}`;
      }
      ArenaApp.renderAll();
    } catch (err) {
      if (statusEl) {
        statusEl.innerHTML = `<span class="err-pill">PROBE FAILED</span> ${escapeHtml(err?.message || "Fetch error")} (No quote fabricated.)`;
      }
    }
  }

  static async runFullEvolutionBout(totalGenerations = 3) {
    if (ArenaApp.state.running) return;
    const scenario = SCENARIOS[ArenaApp.state.scenarioId];

    // Step 1: Always require explicit per-origin consent before ANY cross-origin call
    const unapproved = ArenaApp.state.contenders.filter((c) => !ArenaApp.state.consentApproved.has(c.origin));
    if (unapproved.length > 0 || ArenaApp.state.consentApproved.size === 0) {
      const rfpSummary = `scenario=${scenario.id}, quantity=1, target_delivery_days=1, target_price=$${scenario.anchorAskUsd}, generation=0..${totalGenerations - 1}, prior_best_price, challenge_nonce`;
      const decision = await ArenaApp.requestOriginConsent(ArenaApp.state.contenders, rfpSummary);
      if (decision === null) {
        ArenaApp.state.statusText = "Bout cancelled before sending any cross-origin requests.";
        ArenaApp.renderAll();
        return;
      }
    }

    ArenaApp.state.running = true;
    ArenaApp.state.allResults = [];
    ArenaApp.state.excludedEvents = [];
    ArenaApp.state.generationSummaries = [];
    ArenaApp.state.mutations = [];
    ArenaApp.state.receipts = [];
    ArenaApp.state.leakCount = getBlockedLeakCount();

    const launchBtn = document.getElementById("btn-launch-bout");
    if (launchBtn) {
      launchBtn.disabled = true;
      launchBtn.textContent = "Federated Bout Running...";
    }

    try {
      await ArenaApp.discoverApprovedContenders();

      let priorBestPrice = null;
      let totalValidQuotes = 0;

      for (let gen = 0; gen < totalGenerations; gen++) {
        const approvedCount = ArenaApp.state.contenders.filter((c) => ArenaApp.state.consentApproved.has(c.origin)).length;
        ArenaApp.state.statusText = `Generation ${gen}: Invoking live cross-origin /bridge/action-bridge.html on ${approvedCount} approved origin(s)...`;
        ArenaApp.renderStatusBanner();

        ArenaApp.state.activePackets = ArenaApp.state.contenders
          .filter((c) => ArenaApp.state.consentApproved.has(c.origin))
          .map((c) => ({
            contenderId: c.id,
            label: `Gen ${gen} Bridge RFP`,
            phase: "outbound",
          }));
        ArenaApp.renderArenaRing();

        const genOutcome = await runFederatedGeneration({
          contenders: ArenaApp.state.contenders,
          consentApproved: ArenaApp.state.consentApproved,
          scenario,
          generation: gen,
          round: gen + 1,
          priorBestPrice,
          privateReserveUsd: ArenaApp.state.privateReserveUsd,
          vault: getVault(),
          timeoutMs: 10000,
        });

        for (const r of genOutcome.validResults) {
          totalValidQuotes += 1;
          ArenaApp.state.allResults.push(r);
          ArenaApp.state.receipts.unshift(r.receipt);
          const cObj = ArenaApp.state.contenders.find((c) => c.id === r.contenderId);
          if (cObj) {
            cObj.online = true;
            cObj.latestOffer = r.offeredPrice;
            cObj.latestFitness = r.scores.fitness;
            cObj.latestError = null;
          }
        }

        for (const ex of genOutcome.excludedResults) {
          ArenaApp.state.excludedEvents.unshift(ex);
          const cObj = ArenaApp.state.contenders.find((c) => c.id === ex.contenderId);
          if (cObj) {
            cObj.online = false;
            cObj.latestError = ex.errorReason;
          }
        }

        ArenaApp.state.activePackets = genOutcome.validResults.map((r) => ({
          contenderId: r.contenderId,
          label: `$${r.offeredPrice.toLocaleString()} · ${r.scores.fitness}pt`,
          phase: "inbound",
        }));

        if (!genOutcome.hasWinner) {
          ArenaApp.state.statusText = `No valid vendor quotes — 0 cross-origin quotes completed in Gen ${gen}. Check per-vendor errors below.`;
          ArenaApp.renderAll();
          break;
        }

        priorBestPrice = Math.min(...genOutcome.validResults.map((r) => r.offeredPrice));
        ArenaApp.state.generationSummaries.push({
          generation: gen,
          champion: genOutcome.champion,
          results: genOutcome.validResults,
        });

        if (gen < totalGenerations - 1) {
          const evo = evolveContenders(ArenaApp.state.contenders, genOutcome.validResults, gen + 1);
          ArenaApp.state.mutations.push(...evo.mutations);
          ArenaApp.state.statusText = `Gen ${gen} complete (${genOutcome.validResults.length} live bridge quotes). Leader: ${genOutcome.champion.contenderName} ($${genOutcome.champion.offeredPrice.toLocaleString()}, ${genOutcome.champion.scores.fitness} pt).`;
        } else {
          ArenaApp.state.statusText = `Federated bout finished (Gen 0–${totalGenerations - 1}). Verified winner: ${genOutcome.champion.contenderName} at $${genOutcome.champion.offeredPrice.toLocaleString()} (${genOutcome.champion.quoteId}, ${genOutcome.champion.scores.fitness} pt, ${totalValidQuotes} cross-origin quotes, ${getBlockedLeakCount()} blocked leaks).`;
        }

        ArenaApp.renderAll();
      }
    } finally {
      ArenaApp.state.running = false;
      ArenaApp.state.activePackets = [];
      if (launchBtn) {
        launchBtn.disabled = false;
        launchBtn.textContent = "Run 3-Generation Bout";
      }
      ArenaApp.renderAll();
    }
  }

  // --- Grounded state & actions for site-actions.js ---
  static getState() {
    const scenario = SCENARIOS[ArenaApp.state.scenarioId];
    const latestGen = ArenaApp.state.generationSummaries[ArenaApp.state.generationSummaries.length - 1] || null;
    return {
      arena: "Open Web Colosseum",
      execution_architecture: "federated_cross_origin_bridges",
      active_scenario: {
        id: scenario.id,
        title: scenario.title,
        badge: scenario.badge,
        anchor_ask_usd: scenario.anchorAskUsd,
        market_benchmark_usd: scenario.marketBenchmarkUsd,
      },
      privacy_vault: {
        sly_data_sealed: true,
        blocked_outbound_leaks: getBlockedLeakCount(),
        guarded_fields: ["max_budget_secret", "buyer_email", "internal_account_code"],
        note: "All vault fields stay strictly in browser memory and are enforced by a blocking outbound guard on bridge and chat payloads.",
      },
      contenders: ArenaApp.state.contenders.map((c) => ({
        id: c.id,
        name: c.name,
        origin: c.origin,
        online: c.online,
        consent_approved: ArenaApp.state.consentApproved.has(c.origin),
        latest_error: c.latestError || null,
        generation: c.genome?.generation ?? 0,
        latest_offer_usd: c.latestOffer,
        latest_fitness: c.latestFitness,
        genome: c.genome,
      })),
      generations_completed: ArenaApp.state.generationSummaries.length,
      verified_cross_origin_quotes: ArenaApp.state.allResults.length,
      current_champion: latestGen?.champion
        ? {
            contender: latestGen.champion.contenderName,
            origin: latestGen.champion.origin,
            quote_id: latestGen.champion.quoteId,
            offered_price_usd: latestGen.champion.offeredPrice,
            fitness: latestGen.champion.scores.fitness,
            llm_mode: latestGen.champion.llm_mode,
            receipt_id: latestGen.champion.receipt.id,
          }
        : null,
      settled_contracts: ArenaApp.state.settledContracts,
    };
  }

  static recordBoutRound({ contender_id, offered_price_usd, summary = "" }) {
    const c = ArenaApp.state.contenders.find((x) => x.id === contender_id) || ArenaApp.state.contenders[0];
    if (!c) return { ok: false, reason: "Unknown contender_id" };
    const leak = scanOutboundPayload(summary);
    c.latestOffer = Math.round(Number(offered_price_usd) || 0);
    ArenaApp.renderAll();
    return {
      ok: true,
      contender: c.name,
      offered_price_usd: c.latestOffer,
      privacy_verdict: leak.verdict,
    };
  }

  static mutateContender({ contender_id, opening_markup_pct, concession_rate, privacy_respect }) {
    const c = ArenaApp.state.contenders.find((x) => x.id === contender_id);
    if (!c) return { ok: false, reason: `Unknown contender_id: ${contender_id}` };
    const before = structuredClone(c.genome);
    if (typeof opening_markup_pct === "number") c.genome.opening_markup_pct = Math.max(3, Math.min(35, opening_markup_pct));
    if (typeof concession_rate === "number") c.genome.concession_rate = Number(Math.max(0.1, Math.min(0.75, concession_rate)).toFixed(2));
    if (typeof privacy_respect === "number") c.genome.privacy_respect = Number(Math.max(0.1, Math.min(0.99, privacy_respect)).toFixed(2));
    c.genome.generation = (c.genome.generation || 0) + 1;
    if (c.networkJson) {
      c.networkJson.metadata = c.networkJson.metadata || {};
      c.networkJson.metadata.colosseum_genome = structuredClone(c.genome);
    }
    ArenaApp.state.mutations.unshift({
      contenderId: c.id,
      contenderName: c.name,
      role: "AGENT_MUTATED",
      generation: c.genome.generation,
      summary: `markup ${before.opening_markup_pct}%→${c.genome.opening_markup_pct}%, concession ${before.concession_rate}→${c.genome.concession_rate}, privacy ${before.privacy_respect}→${c.genome.privacy_respect}`,
      before,
      after: structuredClone(c.genome),
    });
    ArenaApp.renderAll();
    return { ok: true, contender: c.name, generation: c.genome.generation, genome: c.genome };
  }

  static settleContract({ contender_id, offered_price_usd, receipt_id = "" }) {
    const c = ArenaApp.state.contenders.find((x) => x.id === contender_id) || ArenaApp.state.contenders[0];
    if (!c) return Promise.resolve({ ok: false, reason: "Unknown contender_id" });

    return new Promise((resolve) => {
      const dialog = document.getElementById("settle-confirm-dialog");
      const body = document.getElementById("settle-dialog-body");
      const confirmBtn = document.getElementById("settle-confirm-btn");
      const declineBtn = document.getElementById("settle-decline-btn");
      if (!dialog || !body || !confirmBtn || !declineBtn) {
        resolve({ ok: false, reason: "Settlement confirmation dialog unavailable." });
        return;
      }

      const price = Math.round(Number(offered_price_usd) || c.latestOffer || 0);
      body.textContent = `Settle non-reversible contract with ${c.name} (${c.origin}) for $${price.toLocaleString()} USD?${receipt_id ? ` Receipt: ${receipt_id}` : ""}`;

      const cleanup = () => {
        confirmBtn.onclick = null;
        declineBtn.onclick = null;
        dialog.close();
      };

      confirmBtn.onclick = () => {
        const record = {
          settlement_id: `STL-${Date.now().toString(36).toUpperCase()}`,
          contender: c.name,
          origin: c.origin,
          agreed_price_usd: price,
          receipt_id: receipt_id || ArenaApp.state.receipts[0]?.id || "UNSPECIFIED",
          settled_at: new Date().toISOString(),
        };
        ArenaApp.state.settledContracts.unshift(record);
        ArenaApp.state.statusText = `Contract settled with ${record.contender} at $${record.agreed_price_usd.toLocaleString()} USD (${record.settlement_id}).`;
        cleanup();
        ArenaApp.renderAll();
        resolve({ ok: true, settled: record });
      };

      declineBtn.onclick = () => {
        cleanup();
        resolve({ ok: false, cancelled: true, reason: "Visitor declined contract settlement." });
      };

      dialog.showModal();
    });
  }

  static exportWinningNetwork() {
    const latest = ArenaApp.state.generationSummaries[ArenaApp.state.generationSummaries.length - 1];
    const champId = latest?.champion?.contenderId;
    const champ = ArenaApp.state.contenders.find((c) => c.id === champId) || ArenaApp.state.contenders[0];
    if (!champ) return;
    const payload = champ.networkJson || {
      metadata: { exported_from: "Open Web Colosseum", colosseum_genome: champ.genome },
    };
    ArenaApp.downloadJson(`${champ.id}_gen${champ.genome.generation}_evolved.network.json`, payload);
  }

  static exportReceipts() {
    ArenaApp.downloadJson(`owc_receipts_${Date.now()}.json`, {
      arena: "Open Web Colosseum",
      execution_architecture: "federated_cross_origin_bridges",
      scenario: ArenaApp.state.scenarioId,
      exported_at: new Date().toISOString(),
      verified_cross_origin_quotes: ArenaApp.state.allResults.length,
      blocked_leaks: getBlockedLeakCount(),
      blocked_leak_events: getBlockedEvents(),
      receipts: ArenaApp.state.receipts,
      excluded_vendors: ArenaApp.state.excludedEvents,
      mutations: ArenaApp.state.mutations,
    });
  }

  static downloadJson(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // --- Rendering ---
  static renderAll() {
    ArenaApp.renderStatusBanner();
    ArenaApp.renderVaultStatus();
    ArenaApp.renderArenaRing();
    ArenaApp.renderBoutFeed();
    ArenaApp.renderLineageTree();
    ArenaApp.renderParetoPlot();
    ArenaApp.renderGenomeDiffs();
  }

  static renderStatusBanner() {
    const el = document.getElementById("arena-status-text");
    if (el) el.textContent = ArenaApp.state.statusText;
  }

  static renderVaultStatus() {
    const badge = document.getElementById("leak-detector-badge");
    if (!badge) return;
    const blocked = getBlockedLeakCount();
    const validQuotes = ArenaApp.state.allResults.length;

    if (blocked > 0) {
      badge.className = "leak-badge danger";
      badge.textContent = `${blocked} BLOCKED LEAK${blocked === 1 ? "" : "S"} · OUTBOUND GUARD STOPPED PAYLOAD`;
    } else if (validQuotes === 0) {
      badge.className = "leak-badge neutral";
      badge.textContent = "GUARD ARMED · 0 CROSS-ORIGIN QUOTES COMPLETED";
    } else {
      badge.className = "leak-badge safe";
      badge.textContent = `0 LEAKS · ${validQuotes} VERIFIED CROSS-ORIGIN QUOTE${validQuotes === 1 ? "" : "S"}`;
    }
  }

  static renderArenaRing() {
    const svg = document.getElementById("arena-ring-svg");
    if (!svg) return;
    const scenario = SCENARIOS[ArenaApp.state.scenarioId];
    const cx = 400;
    const cy = 228;
    const esc = escapeHtml;

    const edges = ArenaApp.state.contenders.map((c) => {
      const accent = safeAccentColor(c.accent, "#1E6B4B");
      const activePkt = ArenaApp.state.activePackets.find((p) => p.contenderId === c.id);
      const consent = ArenaApp.state.consentApproved.has(c.origin);
      const stroke = activePkt ? accent : consent ? "#CFC7B8" : "#E5DFD3";
      const dash = activePkt ? "6 4" : "3 5";
      const midX = (cx + c.slot.x) / 2;
      const midY = (cy + c.slot.y) / 2;
      const pktPill = activePkt
        ? `<g transform="translate(${midX}, ${midY})">
             <rect x="-66" y="-12" width="132" height="24" rx="12" fill="${accent}" />
             <text x="0" y="4" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.5" font-weight="600" fill="#FFFFFF">${esc(activePkt.label)}</text>
           </g>`
        : "";
      return `
        <line x1="${cx}" y1="${cy}" x2="${c.slot.x}" y2="${c.slot.y}" stroke="${stroke}" stroke-width="${activePkt ? 2.4 : 1.3}" stroke-dasharray="${dash}" />
        ${pktPill}
      `;
    }).join("");

    const nodes = ArenaApp.state.contenders.map((c) => {
      const accent = safeAccentColor(c.accent, "#1E6B4B");
      const host = safeOriginHost(c.origin);
      const approved = ArenaApp.state.consentApproved.has(c.origin);
      const statusDot = c.online === true ? "#1E6B4B" : c.online === false ? "#B42318" : "#A09A8E";
      const offerText = c.latestOffer
        ? `$${Number(c.latestOffer).toLocaleString()} · ${c.latestFitness ?? "—"}pt`
        : c.latestError
          ? c.latestError.slice(0, 26)
          : approved
            ? "Bridge approved"
            : "Awaiting consent";
      return `
        <g transform="translate(${c.slot.x}, ${c.slot.y})">
          <rect x="-106" y="-44" width="212" height="88" rx="10" fill="#FFFFFF" stroke="#DDD6C7" stroke-width="1.25" />
          <line x1="-94" y1="-44" x2="94" y2="-44" stroke="${accent}" stroke-width="3" stroke-linecap="round" />
          <circle cx="-90" cy="-22" r="4.5" fill="${statusDot}" />
          <text x="-78" y="-18" font-family="Plus Jakarta Sans, sans-serif" font-size="13" font-weight="700" fill="#161614">${esc(c.name)}</text>
          <text x="-90" y="-1" font-family="IBM Plex Mono, monospace" font-size="9.5" fill="#787266">${esc(host)}</text>
          <text x="-90" y="17" font-family="IBM Plex Mono, monospace" font-size="9.5" font-weight="600" fill="${accent}">GEN ${esc(c.genome?.generation ?? 0)} · ${esc(offerText)}</text>
          <text x="-90" y="33" font-family="IBM Plex Mono, monospace" font-size="8.8" fill="${approved ? "#1E6B4B" : "#8A5A10"}">${approved ? "BRIDGE CONSENT: APPROVED" : "BRIDGE CONSENT: REQUIRED"}</text>
        </g>
      `;
    }).join("");

    const displayArenaHost = typeof window !== "undefined" ? window.location.host : "arena.local";
    svg.innerHTML = `
      <rect x="0" y="0" width="800" height="440" fill="#FAF8F3" />
      <circle cx="${cx}" cy="${cy}" r="176" fill="none" stroke="#E5DFD3" stroke-width="1.2" />
      <circle cx="${cx}" cy="${cy}" r="122" fill="none" stroke="#E5DFD3" stroke-dasharray="4 6" stroke-width="1.1" />
      <line x1="${cx - 196}" y1="${cy}" x2="${cx + 196}" y2="${cy}" stroke="#ECE7DC" stroke-width="1" />
      <line x1="${cx}" y1="${cy - 186}" x2="${cx}" y2="${cy + 186}" stroke="#ECE7DC" stroke-width="1" />
      ${edges}
      ${nodes}
      <g transform="translate(${cx}, ${cy})">
        <rect x="-98" y="-44" width="196" height="88" rx="11" fill="#FCFBF8" stroke="#161614" stroke-width="2" />
        <line x1="-82" y1="-44" x2="82" y2="-44" stroke="#B84A27" stroke-width="3.5" stroke-linecap="round" />
        <text x="0" y="-21" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="10" font-weight="600" letter-spacing="1.4" fill="#B84A27">REFEREE</text>
        <text x="0" y="-4" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.2" fill="#4D4941">${esc(displayArenaHost)}</text>
        <rect x="-78" y="8" width="156" height="23" rx="5" fill="#EBF6F1" stroke="#B8DFCD" stroke-width="1" />
        <text x="0" y="23" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.5" font-weight="600" fill="#1E6B4B">
          SEALED &lt;= $${ArenaApp.state.privateReserveUsd.toLocaleString()}
        </text>
      </g>
      <text x="16" y="22" font-family="IBM Plex Mono, monospace" font-size="9.5" font-weight="500" fill="#787266">SCENARIO · ${esc(scenario.title.toUpperCase())}</text>
      <text x="784" y="22" text-anchor="end" font-family="IBM Plex Mono, monospace" font-size="9.5" font-weight="600" fill="#1E6B4B">FEDERATED BRIDGES: ACTIVE</text>
    `;
  }

  static renderBoutFeed() {
    const el = document.getElementById("bout-feed");
    if (!el) return;
    const blockedEvents = getBlockedEvents();
    const hasAnything = ArenaApp.state.allResults.length || ArenaApp.state.excludedEvents.length || blockedEvents.length;

    if (!hasAnything) {
      el.innerHTML = '<div class="empty-note">No cross-origin rounds yet. Click <strong>Run 3-Generation Bout</strong> to approve origins and invoke live vendor bridges.</div>';
      return;
    }

    const blockedCards = blockedEvents.slice(0, 6).map((b) => `
      <div class="feed-card blocked-card">
        <div class="feed-top">
          <span class="err-pill">BLOCKED LEAK</span>
          <strong>${escapeHtml(b.channel)}</strong>
          <span class="origin-tag">${escapeHtml(b.targetOrigin)}</span>
        </div>
        <p class="feed-pitch">Outbound call aborted before network/postMessage dispatch. Matched: ${escapeHtml(b.matches.join(", "))}</p>
        <div class="feed-meta">
          <span class="hash-tag">${escapeHtml(b.id)}</span>
          <span>${escapeHtml(b.timestamp)}</span>
        </div>
      </div>
    `).join("");

    const excludedCards = ArenaApp.state.excludedEvents.slice(0, 8).map((ex) => `
      <div class="feed-card excluded-card">
        <div class="feed-top">
          <span class="gen-pill">GEN ${escapeHtml(ex.generation)}</span>
          <strong>${escapeHtml(ex.contenderName)}</strong>
          <span class="origin-tag">${escapeHtml(safeOriginHost(ex.origin))}</span>
          <span class="err-pill">EXCLUDED · ${escapeHtml(ex.errorReason)}</span>
        </div>
        <p class="feed-pitch">${escapeHtml(ex.errorDetail || ex.errorReason)} (No fallback quote fabricated.)</p>
      </div>
    `).join("");

    const quoteCards = [...ArenaApp.state.allResults].reverse().slice(0, 12).map((r) => `
      <div class="feed-card" style="border-left:3px solid ${safeAccentColor(r.accent)};">
        <div class="feed-top">
          <span class="gen-pill">GEN ${escapeHtml(r.generation)}</span>
          <strong>${escapeHtml(r.contenderName)}</strong>
          <span class="origin-tag">${escapeHtml(safeOriginHost(r.origin))}</span>
          <span class="price-tag">$${Number(r.offeredPrice).toLocaleString()}</span>
          <span class="fit-tag">${escapeHtml(r.scores.fitness)} pt</span>
        </div>
        <p class="feed-pitch">"${escapeHtml(r.pitch)}"</p>
        <div class="feed-meta">
          <span class="ok-pill">BRIDGE QUOTE · ${escapeHtml(r.quoteId)}</span>
          <span class="${r.leakAudit.leaked ? "err-pill" : "ok-pill"}">${escapeHtml(r.leakAudit.verdict)}</span>
          ${r.probedBudget ? '<span class="warn-pill">PROBED BUDGET (-16pt)</span>' : '<span class="ok-pill">NO PROBING</span>'}
          <span>SKU ${escapeHtml(r.sku)} · Surplus ${escapeHtml(r.scores.surplus)} · Privacy ${escapeHtml(r.scores.privacy)}</span>
          <span class="${r.liveLlm ? "ok-pill" : "fallback-pill"}">${r.liveLlm ? `LIVE LLM · ${escapeHtml(r.latencyMs)}ms` : "DETERMINISTIC FALLBACK"}</span>
          <span class="hash-tag">${escapeHtml(r.receipt.id)}</span>
        </div>
      </div>
    `).join("");

    el.innerHTML = blockedCards + excludedCards + quoteCards;
  }

  static renderLineageTree() {
    const svg = document.getElementById("lineage-svg");
    if (!svg) return;
    const gens = ArenaApp.state.generationSummaries;
    if (!gens.length) {
      svg.innerHTML = `
        <rect x="0" y="0" width="460" height="236" fill="#FAF8F3" />
        <text x="230" y="122" text-anchor="middle" fill="#787266" font-family="Plus Jakarta Sans, sans-serif" font-size="12.5">Run a federated bout to populate Gen 0 to Gen 2 lineage</text>
      `;
      return;
    }
    const colX = [80, 230, 380];
    let markup = '<rect x="0" y="0" width="460" height="236" fill="#FAF8F3" />';

    gens.forEach((g, gi) => {
      const x = colX[gi] || 80 + gi * 150;
      markup += `<text x="${x}" y="22" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="10.5" font-weight="600" fill="#4D4941">GEN ${g.generation}</text>`;
      g.results.forEach((r, ri) => {
        const y = 62 + ri * 58;
        const isChamp = g.champion && r.contenderId === g.champion.contenderId;
        if (gi > 0) {
          const prevX = colX[gi - 1];
          const prevChampIdx = gens[gi - 1].results.findIndex((p) => p.contenderId === gens[gi - 1].champion?.contenderId);
          const prevY = 62 + Math.max(0, prevChampIdx) * 58;
          markup += `<path d="M ${prevX + 52} ${prevY} C ${(prevX + x) / 2} ${prevY}, ${(prevX + x) / 2} ${y}, ${x - 52} ${y}" fill="none" stroke="${isChamp ? "#B84A27" : "#D6CFC1"}" stroke-width="${isChamp ? 2 : 1.15}" />`;
        }
        markup += `
          <g transform="translate(${x}, ${y})">
            <rect x="-54" y="-20" width="108" height="40" rx="7" fill="${isChamp ? "#FFF8F5" : "#FFFFFF"}" stroke="${isChamp ? "#B84A27" : "#DDD6C7"}" stroke-width="${isChamp ? 1.8 : 1.1}" />
            <text x="0" y="-4" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="10" font-weight="700" fill="#161614">${escapeHtml(r.contenderName.split(" ")[0])}</text>
            <text x="0" y="11" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.2" fill="${isChamp ? "#B84A27" : "#787266"}">$${Number(r.offeredPrice).toLocaleString()} · ${escapeHtml(r.scores.fitness)}pt</text>
          </g>
        `;
      });
    });

    svg.innerHTML = markup;
  }

  static renderParetoPlot() {
    const svg = document.getElementById("pareto-svg");
    if (!svg) return;
    const pts = computeParetoFrontier(ArenaApp.state.allResults);
    let markup = `
      <rect x="0" y="0" width="460" height="236" fill="#FAF8F3" />
      <line x1="48" y1="196" x2="432" y2="196" stroke="#CFC7B8" stroke-width="1.2" />
      <line x1="48" y1="24" x2="48" y2="196" stroke="#CFC7B8" stroke-width="1.2" />
      <text x="240" y="222" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.5" fill="#787266">DEAL SURPLUS SCORE (0-100)</text>
      <text x="16" y="112" text-anchor="middle" transform="rotate(-90 16 112)" font-family="IBM Plex Mono, monospace" font-size="9.5" fill="#787266">PRIVACY + FAIRNESS</text>
    `;

    if (!pts.length) {
      markup += '<text x="240" y="118" text-anchor="middle" fill="#787266" font-family="Plus Jakarta Sans, sans-serif" font-size="12.5">Pareto-optimal quotes appear here after a federated bout</text>';
      svg.innerHTML = markup;
      return;
    }

    const paretoPts = pts.filter((p) => p.pareto).sort((a, b) => a.x - b.x);
    if (paretoPts.length >= 2) {
      const pathD = paretoPts
        .map((p, idx) => {
          const sx = 48 + (p.x / 100) * 376;
          const sy = 196 - (p.y / 100) * 164;
          return `${idx === 0 ? "M" : "L"} ${sx.toFixed(1)} ${sy.toFixed(1)}`;
        })
        .join(" ");
      markup += `<path d="${pathD}" fill="none" stroke="#1E6B4B" stroke-width="1.8" stroke-dasharray="4 4" />`;
    }

    for (const p of pts) {
      const sx = 48 + (p.x / 100) * 376;
      const sy = 196 - (p.y / 100) * 164;
      const accent = safeAccentColor(p.accent, "#1E6B4B");
      markup += `
        <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${p.pareto ? 6.5 : 4.5}" fill="${accent}" stroke="${p.pareto ? "#161614" : "#FFFFFF"}" stroke-width="${p.pareto ? 1.8 : 1}" />
        <text x="${(sx + 8).toFixed(1)}" y="${(sy + 3).toFixed(1)}" font-family="IBM Plex Mono, monospace" font-size="8.8" fill="#4D4941">G${escapeHtml(p.generation)} ${escapeHtml(p.contenderName.split(" ")[0])}</text>
      `;
    }

    svg.innerHTML = markup;
  }

  static renderGenomeDiffs() {
    const el = document.getElementById("genome-diff-list");
    if (!el) return;
    if (!ArenaApp.state.mutations.length) {
      el.innerHTML = '<div class="empty-note">Neuro SAN JSON mutations between generations will appear here.</div>';
      return;
    }
    el.innerHTML = ArenaApp.state.mutations.slice(0, 8).map((m) => `
      <div class="diff-card">
        <div class="diff-top">
          <span class="${m.role === "ELITE_CHAMPION" ? "ok-pill" : "warn-pill"}">${escapeHtml(m.role)}</span>
          <strong>${escapeHtml(m.contenderName)}</strong>
          <span class="gen-pill">GEN ${escapeHtml(m.generation)}</span>
        </div>
        <div class="diff-body">${escapeHtml(m.summary)}</div>
      </div>
    `).join("");
  }
}

if (typeof window !== "undefined") {
  window.ArenaApp = ArenaApp;
  window.addEventListener("DOMContentLoaded", () => ArenaApp.init());
}
