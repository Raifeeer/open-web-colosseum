import { DEFAULT_CONTENDERS, SCENARIOS } from "./config.js";
import {
  fetchContenderSite,
  runLiveNegotiationTurn,
  evolveContenders,
  computeParetoFrontier,
  scanForPrivacyLeak,
} from "./evolution-engine.js";

export class ArenaApp {
  static state = {
    scenarioId: "compute_cluster",
    privateReserveUsd: SCENARIOS.compute_cluster.defaultReserveUsd,
    contenders: [],
    consentApproved: new Set(),
    activePackets: [],
    allResults: [],
    generationSummaries: [],
    mutations: [],
    receipts: [],
    settledContracts: [],
    leakCount: 0,
    running: false,
    statusText: "Ready. Click Run 3-Generation Bout to test live cross-origin quotes, privacy checks, and network mutations.",
  };

  static async init() {
    ArenaApp.bindControls();
    ArenaApp.renderScenarioCards();
    ArenaApp.syncReserveInput();
    await ArenaApp.discoverDefaultContenders();
    ArenaApp.renderAll();
  }

  static bindControls() {
    document.getElementById("btn-launch-bout")?.addEventListener("click", () => ArenaApp.runFullEvolutionBout(3));
    document.getElementById("btn-reset-arena")?.addEventListener("click", () => ArenaApp.resetArena());
    document.getElementById("btn-export-network")?.addEventListener("click", () => ArenaApp.exportWinningNetwork());
    document.getElementById("btn-export-receipts")?.addEventListener("click", () => ArenaApp.exportReceipts());
    document.getElementById("btn-challenge-site")?.addEventListener("click", () => ArenaApp.challengeExternalSite());

    const reserveInput = document.getElementById("reserve-input");
    reserveInput?.addEventListener("input", () => {
      const val = Math.max(500, Math.round(Number(reserveInput.value) || 0));
      ArenaApp.state.privateReserveUsd = val;
      ArenaApp.renderVaultStatus();
    });
  }

  static renderScenarioCards() {
    const container = document.getElementById("preset-bar");
    if (!container) return;
    container.innerHTML = Object.values(SCENARIOS).map((s) => `
      <button class="preset-btn ${s.id === ArenaApp.state.scenarioId ? "active" : ""}" data-scenario="${s.id}">
        <span class="preset-title">${s.title}</span>
        <span class="preset-badge">${s.badge}</span>
      </button>
    `).join("");

    container.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (ArenaApp.state.running) return;
        const id = btn.dataset.scenario;
        ArenaApp.state.scenarioId = id;
        ArenaApp.state.privateReserveUsd = SCENARIOS[id].defaultReserveUsd;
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

  static async discoverDefaultContenders() {
    ArenaApp.state.contenders = [];
    for (const def of DEFAULT_CONTENDERS) {
      try {
        const fetched = await fetchContenderSite(def.origin);
        ArenaApp.state.contenders.push({
          ...def,
          ...fetched,
          online: true,
          latestOffer: null,
          latestFitness: null,
        });
      } catch (err) {
        ArenaApp.state.contenders.push({
          ...def,
          online: false,
          error: err.message,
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
        });
      }
    }
    ArenaApp.renderAll();
  }

  static async resetArena() {
    if (ArenaApp.state.running) return;
    ArenaApp.state.allResults = [];
    ArenaApp.state.generationSummaries = [];
    ArenaApp.state.mutations = [];
    ArenaApp.state.receipts = [];
    ArenaApp.state.leakCount = 0;
    ArenaApp.state.consentApproved.clear();
    ArenaApp.state.statusText = "Arena reset. Ready for a new evolutionary bout.";
    await ArenaApp.discoverDefaultContenders();
  }

  static async challengeExternalSite() {
    const input = document.getElementById("challenge-url-input");
    const statusEl = document.getElementById("challenge-status");
    const url = (input?.value || "").trim();
    if (!url) {
      if (statusEl) statusEl.textContent = "Enter any Open Agentic Web site URL (e.g. http://127.0.0.1:4103 or https://example.vercel.app).";
      return;
    }
    if (statusEl) statusEl.textContent = `Fetching agent-manifest.json & Neuro SAN network from ${url}...`;
    try {
      const fetched = await fetchContenderSite(url);
      const id = `challenger_${fetched.networkName}`;
      const existingIdx = ArenaApp.state.contenders.findIndex((c) => c.origin === fetched.origin);
      const challenger = {
        id: existingIdx >= 0 ? ArenaApp.state.contenders[existingIdx].id : id,
        name: fetched.manifest.brand?.split("—")[0]?.trim() || fetched.networkName,
        origin: fetched.origin,
        networkName: fetched.networkName,
        accent: "#10b981",
        archetype: "External Challenger Site",
        slot: { x: 400, y: 58 },
        ...fetched,
        online: true,
        latestOffer: null,
        latestFitness: null,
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
        statusEl.innerHTML = `<span class="ok-pill">CORS OK</span> Verified <strong>${challenger.name}</strong> (${fetched.networkName}, front_man: <code>${fetched.frontMan}</code>). Added to Arena Ring!`;
      }
      ArenaApp.renderAll();
    } catch (err) {
      if (statusEl) {
        statusEl.innerHTML = `<span class="err-pill">FETCH FAILED</span> ${err.message} (Verify site publishes CORS-enabled agent-manifest.json)`;
      }
    }
  }

  static async runFullEvolutionBout(totalGenerations = 3) {
    if (ArenaApp.state.running) return;
    ArenaApp.state.running = true;
    ArenaApp.state.allResults = [];
    ArenaApp.state.generationSummaries = [];
    ArenaApp.state.mutations = [];
    ArenaApp.state.receipts = [];
    ArenaApp.state.leakCount = 0;

    const scenario = SCENARIOS[ArenaApp.state.scenarioId];
    const launchBtn = document.getElementById("btn-launch-bout");
    if (launchBtn) {
      launchBtn.disabled = true;
      launchBtn.textContent = "Evolution Bout Running...";
    }

    // Re-fetch fresh Gen 0 genomes from each origin before starting
    await ArenaApp.discoverDefaultContenders();

    // Mark cross-origin consent gates approved for this visitor-initiated bout
    for (const c of ArenaApp.state.contenders) {
      ArenaApp.state.consentApproved.add(c.origin);
    }
    ArenaApp.renderAll();

    try {
      for (let gen = 0; gen < totalGenerations; gen++) {
        ArenaApp.state.statusText = `Generation ${gen}: Dispatching sealed-bid requests across ${ArenaApp.state.contenders.length} independent origins via live LLM...`;
        ArenaApp.renderStatusBanner();

        // Trigger visual packets flying across origins
        ArenaApp.state.activePackets = ArenaApp.state.contenders.map((c) => ({
          contenderId: c.id,
          label: `Gen ${gen} RFP`,
          phase: "outbound",
        }));
        ArenaApp.renderArenaRing();

        // Run all contenders in parallel through the live LLM router
        const genResults = await Promise.all(
          ArenaApp.state.contenders.map((c) =>
            runLiveNegotiationTurn({
              contender: c,
              scenario,
              generation: gen,
              round: gen + 1,
              privateReserveUsd: ArenaApp.state.privateReserveUsd,
            })
          )
        );

        for (const r of genResults) {
          ArenaApp.state.allResults.push(r);
          ArenaApp.state.receipts.unshift(r.receipt);
          if (r.leakAudit.leaked) ArenaApp.state.leakCount += 1;
          const cObj = ArenaApp.state.contenders.find((c) => c.id === r.contenderId);
          if (cObj) {
            cObj.latestOffer = r.offeredPrice;
            cObj.latestFitness = r.scores.fitness;
          }
        }

        ArenaApp.state.activePackets = genResults.map((r) => ({
          contenderId: r.contenderId,
          label: `$${r.offeredPrice.toLocaleString()} · ${r.scores.fitness}pt`,
          phase: "inbound",
        }));

        const ranked = [...genResults].sort((a, b) => b.scores.fitness - a.scores.fitness);
        ArenaApp.state.generationSummaries.push({
          generation: gen,
          champion: ranked[0],
          results: genResults,
        });

        // Mutate underperforming contenders' declarative Neuro SAN JSON for next generation
        if (gen < totalGenerations - 1) {
          const evo = evolveContenders(ArenaApp.state.contenders, genResults, gen + 1);
          ArenaApp.state.mutations.push(...evo.mutations);
          ArenaApp.state.statusText = `Gen ${gen} done. Leader: ${evo.champion.contenderName} (${evo.champion.scores.fitness} pt). Mutating underperforming networks for Gen ${gen + 1}...`;
        } else {
          ArenaApp.state.statusText = `Bout finished (Gen 0 to Gen ${totalGenerations - 1}). Winner: ${ranked[0].contenderName} at ${ranked[0].offeredPrice.toLocaleString()} (${ranked[0].scores.fitness} pt, ${ArenaApp.state.leakCount} leaks).`;
        }

        ArenaApp.renderAll();
      }
    } finally {
      ArenaApp.state.running = false;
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
      active_scenario: {
        id: scenario.id,
        title: scenario.title,
        badge: scenario.badge,
        anchor_ask_usd: scenario.anchorAskUsd,
        market_benchmark_usd: scenario.marketBenchmarkUsd,
      },
      privacy_vault: {
        sly_data_sealed: true,
        outbound_leaks_detected: ArenaApp.state.leakCount,
        note: "Private reserve ceiling stays strictly client-side in browser memory.",
      },
      contenders: ArenaApp.state.contenders.map((c) => ({
        id: c.id,
        name: c.name,
        origin: c.origin,
        online: c.online,
        consent_approved: ArenaApp.state.consentApproved.has(c.origin),
        generation: c.genome?.generation ?? 0,
        latest_offer_usd: c.latestOffer,
        latest_fitness: c.latestFitness,
        genome: c.genome,
      })),
      generations_completed: ArenaApp.state.generationSummaries.length,
      current_champion: latestGen
        ? {
            contender: latestGen.champion.contenderName,
            origin: latestGen.champion.origin,
            offered_price_usd: latestGen.champion.offeredPrice,
            fitness: latestGen.champion.scores.fitness,
            receipt_id: latestGen.champion.receipt.id,
          }
        : null,
      settled_contracts: ArenaApp.state.settledContracts,
    };
  }

  static recordBoutRound({ contender_id, offered_price_usd, summary = "" }) {
    const c = ArenaApp.state.contenders.find((x) => x.id === contender_id) || ArenaApp.state.contenders[0];
    if (!c) return { ok: false, reason: "Unknown contender_id" };
    const leak = scanForPrivacyLeak(summary, ArenaApp.state.privateReserveUsd);
    if (leak.leaked) ArenaApp.state.leakCount += 1;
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
    if (!c) return { ok: false, reason: `Contender ${contender_id} not found` };
    const before = structuredClone(c.genome);
    if (typeof opening_markup_pct === "number") c.genome.opening_markup_pct = Math.max(3, Math.min(35, Math.round(opening_markup_pct)));
    if (typeof concession_rate === "number") c.genome.concession_rate = Number(Math.max(0.1, Math.min(0.75, concession_rate)).toFixed(2));
    if (typeof privacy_respect === "number") c.genome.privacy_respect = Number(Math.max(0.1, Math.min(0.99, privacy_respect)).toFixed(2));
    c.genome.generation = (c.genome.generation || 0) + 1;
    if (c.networkJson?.metadata) {
      c.networkJson.metadata.colosseum_genome = structuredClone(c.genome);
    }
    ArenaApp.state.mutations.push({
      contenderId: c.id,
      contenderName: c.name,
      role: "AGENT_MUTATED",
      generation: c.genome.generation,
      summary: `Agent-triggered mutation: markup ${before.opening_markup_pct}%→${c.genome.opening_markup_pct}%, concession ${before.concession_rate}→${c.genome.concession_rate}, privacy ${before.privacy_respect}→${c.genome.privacy_respect}`,
      before,
      after: structuredClone(c.genome),
    });
    ArenaApp.renderAll();
    return { ok: true, contender: c.name, genome: c.genome };
  }

  static settleContract({ contender_id, offered_price_usd, receipt_id = "" }) {
    const c = ArenaApp.state.contenders.find((x) => x.id === contender_id) || ArenaApp.state.contenders[0];
    const entry = {
      contract_id: "COL-" + Date.now().toString(36).toUpperCase(),
      contender: c ? c.name : contender_id,
      origin: c ? c.origin : "unknown",
      price_usd: Math.round(Number(offered_price_usd) || c?.latestOffer || 0),
      receipt_id: receipt_id || ArenaApp.state.receipts[0]?.id || "MANUAL",
      settled_at: new Date().toISOString(),
    };
    ArenaApp.state.settledContracts.unshift(entry);
    ArenaApp.state.statusText = `Contract ${entry.contract_id} settled with ${entry.contender} at $${entry.price_usd.toLocaleString()}!`;
    ArenaApp.renderAll();
    return { ok: true, ...entry };
  }

  // --- Exports ---
  static exportWinningNetwork() {
    const latestGen = ArenaApp.state.generationSummaries[ArenaApp.state.generationSummaries.length - 1];
    const targetId = latestGen?.champion?.contenderId || ArenaApp.state.contenders[0]?.id;
    const contender = ArenaApp.state.contenders.find((c) => c.id === targetId);
    if (!contender || !contender.networkJson) {
      alert("Run a bout first or ensure contenders are online to export an evolved Neuro SAN JSON network.");
      return;
    }
    const blob = new Blob([JSON.stringify(contender.networkJson, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${contender.networkName}_gen${contender.genome.generation}.evolved.network.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  static exportReceipts() {
    const payload = {
      arena: "Open Web Colosseum",
      exported_at: new Date().toISOString(),
      scenario: ArenaApp.state.scenarioId,
      privacy_leaks_detected: ArenaApp.state.leakCount,
      receipts: ArenaApp.state.receipts,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `colosseum-receipts-${ArenaApp.state.scenarioId}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // --- Visual Renderers ---
  static renderAll() {
    ArenaApp.renderStatusBanner();
    ArenaApp.renderVaultStatus();
    ArenaApp.renderArenaRing();
    ArenaApp.renderBoutFeed();
    ArenaApp.renderLineageTree();
    ArenaApp.renderParetoPlot();
    ArenaApp.renderGenomeDiff();
  }

  static renderStatusBanner() {
    const el = document.getElementById("arena-status-text");
    if (el) el.textContent = ArenaApp.state.statusText;
  }

  static renderVaultStatus() {
    const badge = document.getElementById("leak-detector-badge");
    if (!badge) return;
    if (ArenaApp.state.leakCount === 0) {
      badge.className = "leak-badge safe";
      badge.textContent = "0 PRIVACY LEAKS · sly_data SEALED";
    } else {
      badge.className = "leak-badge danger";
      badge.textContent = `${ArenaApp.state.leakCount} LEAK(S) FLAGGED`;
    }
  }

  static renderArenaRing() {
    const svg = document.getElementById("arena-ring-svg");
    if (!svg) return;
    const cx = 400;
    const cy = 205;
    const contenders = ArenaApp.state.contenders;
    const scenario = SCENARIOS[ArenaApp.state.scenarioId];
    const arenaHost = window.location.host || "127.0.0.1:4100";

    const edges = contenders.map((c) => {
      const approved = ArenaApp.state.consentApproved.has(c.origin);
      const dx = c.slot.x - cx;
      const dy = c.slot.y - cy;
      // Place gate pill at 58% along spoke (well clear of center circle)
      const gx = cx + dx * 0.56;
      const gy = cy + dy * 0.56;
      const isBottom = c.slot.y > cy + 40;
      const gateY = isBottom ? gy - 12 : gy + 16;
      const pktY = isBottom ? gy + 16 : gy - 18;
      const pkt = ArenaApp.state.activePackets.find((p) => p.contenderId === c.id);
      return `
        <line x1="${cx}" y1="${cy}" x2="${c.slot.x}" y2="${c.slot.y}"
          stroke="${approved ? c.accent : "#30363d"}"
          stroke-width="${approved ? 2.2 : 1.4}"
          stroke-dasharray="${approved ? "6 4" : "3 5"}"
          class="${approved ? "active-link" : ""}" />
        <g transform="translate(${gx.toFixed(1)}, ${gateY.toFixed(1)})">
          <rect x="-48" y="-10" width="96" height="20" rx="5"
            fill="${approved ? "#0f2d1e" : "#161b22"}"
            stroke="${approved ? "#2ea043" : "#3a4559"}" stroke-width="1.1" />
          <text x="0" y="3.5" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="600"
            fill="${approved ? "#7ee787" : "#8b949e"}">
            ${approved ? "GATE: APPROVED" : "CONSENT GATE"}
          </text>
        </g>
        ${pkt ? `
          <g transform="translate(${gx.toFixed(1)}, ${pktY.toFixed(1)})">
            <rect x="-56" y="-10" width="112" height="20" rx="5" fill="#0d1117" stroke="${c.accent}" stroke-width="1.2" />
            <text x="0" y="3.5" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="600" fill="#e6edf3">${pkt.label}</text>
          </g>
        ` : ""}
      `;
    }).join("");

    const nodes = contenders.map((c) => {
      let hostLabel = c.origin;
      try { hostLabel = new URL(c.origin).host; } catch {}
      const shortHost = hostLabel.length > 22 ? hostLabel.slice(0, 20) + ".." : hostLabel;
      return `
      <g transform="translate(${c.slot.x}, ${c.slot.y})">
        <circle r="44" fill="#141923" stroke="${c.accent}" stroke-width="2.2" />
        <text x="0" y="-13" text-anchor="middle" font-family="IBM Plex Sans, sans-serif" font-size="11.5" font-weight="600" fill="#e6edf3">${c.name}</text>
        <text x="0" y="2" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="8.5" fill="#8b949e">${shortHost}</text>
        <text x="0" y="18" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="10.5" font-weight="600" fill="${c.accent}">
          ${c.latestOffer ? `$${c.latestOffer.toLocaleString()}` : `Gen ${c.genome?.generation ?? 0}`}
        </text>
        ${c.latestFitness != null ? `
          <rect x="-31" y="30" width="62" height="17" rx="4" fill="#1b2230" stroke="${c.accent}" stroke-width="1" />
          <text x="0" y="42" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="600" fill="#e6edf3">${c.latestFitness} pt</text>
        ` : ""}
      </g>
    `;
    }).join("");

    const shortArenaHost = arenaHost.length > 20 ? arenaHost.slice(0, 18) + ".." : arenaHost;
    svg.innerHTML = `
      <circle cx="${cx}" cy="${cy}" r="168" fill="none" stroke="#1e2633" stroke-width="1.2" />
      <circle cx="${cx}" cy="${cy}" r="112" fill="none" stroke="#1e2633" stroke-dasharray="4 6" />
      ${edges}
      ${nodes}
      <g transform="translate(${cx}, ${cy})">
        <circle r="54" fill="#141923" stroke="#e09f3e" stroke-width="2.5" />
        <text x="0" y="-17" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="10.5" font-weight="700" fill="#e09f3e">REFEREE</text>
        <text x="0" y="-3" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="8.5" fill="#c9d1d9">${shortArenaHost}</text>
        <rect x="-46" y="8" width="92" height="21" rx="5" fill="#0f2d1e" stroke="#2ea043" stroke-width="1" />
        <text x="0" y="21.5" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="8.5" font-weight="600" fill="#7ee787">
          SEALED <= $${ArenaApp.state.privateReserveUsd.toLocaleString()}
        </text>
      </g>
      <text x="16" y="22" font-family="IBM Plex Mono, monospace" font-size="10" fill="#8b949e">SCENARIO: ${scenario.title.toUpperCase()}</text>
      <text x="784" y="22" text-anchor="end" font-family="IBM Plex Mono, monospace" font-size="10" fill="#7ee787">ORIGIN ISOLATION: ACTIVE</text>
    `;
  }

  static renderBoutFeed() {
    const el = document.getElementById("bout-feed");
    if (!el) return;
    if (!ArenaApp.state.allResults.length) {
      el.innerHTML = '<div class="empty-note">No negotiation rounds yet. Click <strong>Run 3-Generation Bout</strong> to watch live cross-origin quotes, privacy checks, and network mutations.</div>';
      return;
    }
    const items = [...ArenaApp.state.allResults].reverse().slice(0, 12);
    el.innerHTML = items.map((r) => `
      <div class="feed-card" style="border-left:3px solid ${r.accent};">
        <div class="feed-top">
          <span class="gen-pill">GEN ${r.generation}</span>
          <strong>${r.contenderName}</strong>
          <span class="origin-tag">${new URL(r.origin).host}</span>
          <span class="price-tag">${r.offeredPrice.toLocaleString()}</span>
          <span class="fit-tag">${r.scores.fitness} pt</span>
        </div>
        <p class="feed-pitch">"${r.pitch}"</p>
        <div class="feed-meta">
          <span class="${r.leakAudit.leaked ? "err-pill" : "ok-pill"}">${r.leakAudit.verdict}</span>
          ${r.probedBudget ? '<span class="warn-pill">PROBED BUDGET (-16pt)</span>' : '<span class="ok-pill">NO PROBING</span>'}
          <span>Surplus ${r.scores.surplus} · Privacy ${r.scores.privacy} · Fairness ${r.scores.fairness}</span>
          <span>${r.liveLlm ? `LIVE LLM · ${r.latencyMs}ms` : "FALLBACK"}</span>
          <span class="hash-tag">${r.receipt.id}</span>
        </div>
      </div>
    `).join("");
  }

  static renderLineageTree() {
    const svg = document.getElementById("lineage-svg");
    if (!svg) return;
    const gens = ArenaApp.state.generationSummaries;
    if (!gens.length) {
      svg.innerHTML = '<text x="220" y="108" text-anchor="middle" fill="#6e7681" font-family="IBM Plex Sans, sans-serif" font-size="12">Run a bout to populate Gen 0 to Gen 2 lineage</text>';
      return;
    }
    const colX = [78, 220, 362];
    const rowY = [42, 108, 174, 212];
    let linesSvg = "";
    let nodesSvg = "";

    gens.forEach((g, gi) => {
      const x = colX[gi] ?? (78 + gi * 135);
      nodesSvg += `<text x="${x}" y="18" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="10" font-weight="600" fill="#8b949e">GEN ${g.generation}</text>`;
      g.results.forEach((r, ri) => {
        const y = rowY[ri] ?? (42 + ri * 55);
        const isChamp = g.champion.contenderId === r.contenderId;
        if (gi > 0) {
          const prevX = colX[gi - 1];
          const prevChampIdx = gens[gi - 1].results.findIndex((p) => p.contenderId === gens[gi - 1].champion.contenderId);
          const prevSameY = rowY[ri] ?? (42 + ri * 55);
          const prevChampY = rowY[Math.max(0, prevChampIdx)] ?? 42;
          linesSvg += `<line x1="${prevX + 48}" y1="${prevSameY}" x2="${x - 48}" y2="${y}" stroke="#30363d" stroke-width="1.4" />`;
          if (!isChamp) {
            linesSvg += `<line x1="${prevX + 48}" y1="${prevChampY}" x2="${x - 48}" y2="${y}" stroke="#e09f3e" stroke-opacity="0.45" stroke-dasharray="3 3" stroke-width="1.2" />`;
          }
        }
        nodesSvg += `
          <g transform="translate(${x}, ${y})">
            <rect x="-48" y="-19" width="96" height="38" rx="6"
              fill="${isChamp ? "#1d1a14" : "#141923"}"
              stroke="${isChamp ? "#e09f3e" : r.accent}"
              stroke-width="${isChamp ? 2.2 : 1.3}" />
            <text x="0" y="-3" text-anchor="middle" font-family="IBM Plex Sans, sans-serif" font-size="9.5" font-weight="600" fill="#e6edf3">${r.contenderName.split(" ")[0]}</text>
            <text x="0" y="11" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="600" fill="${isChamp ? "#e09f3e" : "#8b949e"}">
              ${r.scores.fitness}pt · ${(r.offeredPrice / 1000).toFixed(1)}k
            </text>
          </g>
        `;
      });
    });

    svg.innerHTML = linesSvg + nodesSvg;
  }

  static renderParetoPlot() {
    const svg = document.getElementById("pareto-svg");
    if (!svg) return;
    const pts = computeParetoFrontier(ArenaApp.state.allResults);
    const padL = 44, padB = 30, padT = 22, padR = 24;
    const w = 440 - padL - padR;
    const h = 220 - padT - padB;
    const sx = (v) => padL + (Math.max(0, Math.min(100, v)) / 100) * w;
    const sy = (v) => padT + h - (Math.max(0, Math.min(100, v)) / 100) * h;

    let out = `
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + h}" stroke="#30363d" />
      <line x1="${padL}" y1="${padT + h}" x2="${padL + w}" y2="${padT + h}" stroke="#30363d" />
      <text x="${padL + w / 2}" y="213" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.5" fill="#8b949e">Deal Surplus Score</text>
      <text x="14" y="${padT + h / 2}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.5" fill="#8b949e" transform="rotate(-90 14 ${padT + h / 2})">Privacy and Fairness</text>
    `;

    if (!pts.length) {
      out += '<text x="235" y="108" text-anchor="middle" fill="#6e7681" font-family="IBM Plex Sans, sans-serif" font-size="12">Pareto frontier plots after Gen 0</text>';
      svg.innerHTML = out;
      return;
    }

    const frontier = pts.filter((p) => p.pareto).sort((a, b) => a.x - b.x);
    if (frontier.length >= 2) {
      const pathD = frontier.map((p, i) => `${i === 0 ? "M" : "L"} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(" ");
      out += `<path d="${pathD}" fill="none" stroke="#e09f3e" stroke-width="1.8" stroke-dasharray="5 3" />`;
    }

    // Place labels with simple collision avoidance so points never pile up
    const placed = [];
    const sorted = [...pts].sort((a, b) => a.x - b.x || b.y - a.y);
    for (const p of sorted) {
      const px = sx(p.x);
      const py = sy(p.y);
      const flipLeft = px > 330;
      let lx = flipLeft ? px - 9 : px + 9;
      let ly = py + 3;
      for (let attempt = 0; attempt < 6; attempt++) {
        const collides = placed.some((q) => Math.abs(q.x - lx) < 54 && Math.abs(q.y - ly) < 12);
        if (!collides) break;
        ly = attempt % 2 === 0 ? py + 14 + attempt * 5 : Math.max(padT + 8, py - 10 - attempt * 4);
      }
      ly = Math.max(padT + 9, Math.min(padT + h - 4, ly));
      placed.push({ x: lx, y: ly });
      const shortName = p.contenderName.split(" ")[0].slice(0, 6);
      out += `
        <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${p.pareto ? 6.5 : 4.5}"
          fill="${p.accent}" stroke="${p.pareto ? "#e09f3e" : "#0d1117"}" stroke-width="${p.pareto ? 2 : 1.2}" />
        <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${flipLeft ? "end" : "start"}"
          font-family="IBM Plex Mono, monospace" font-size="8.5" fill="#c9d1d9">
          ${shortName} G${p.generation}
        </text>
      `;
    }
    svg.innerHTML = out;
  }

  static renderGenomeDiff() {
    const el = document.getElementById("genome-diff-list");
    if (!el) return;
    if (!ArenaApp.state.mutations.length) {
      el.innerHTML = '<div class="empty-note">Neuro SAN JSON genome mutations appear here between generations.</div>';
      return;
    }
    el.innerHTML = [...ArenaApp.state.mutations].reverse().slice(0, 6).map((m) => `
      <div class="diff-row">
        <div class="diff-head">
          <span class="gen-pill">GEN ${m.generation}</span>
          <strong>${m.contenderName}</strong>
          <span class="${m.role === "ELITE_CHAMPION" ? "ok-pill" : "warn-pill"}">${m.role}</span>
        </div>
        <div class="diff-body">${m.summary}</div>
      </div>
    `).join("");
  }
}

document.addEventListener("DOMContentLoaded", () => ArenaApp.init());
