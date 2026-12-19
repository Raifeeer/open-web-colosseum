import { DEFAULT_CONTENDERS, SCENARIOS } from "./config.js";
import { escapeHtml, safeHttpUrl, safeAccentColor, safeOriginHost } from "./sanitize.js";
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
    // Show the three contenders from local config only. No request leaves this origin
    // until the visitor starts a bout, so the page never contacts a partner unasked.
    ArenaApp.seedDefaultContenders();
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
    }));
  }

  static async discoverDefaultContenders() {
    // Keep visitor-added challengers; only refresh the three default contenders.
    const challengers = ArenaApp.state.contenders.filter((c) => !DEFAULT_CONTENDERS.some((d) => d.id === c.id));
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
    ArenaApp.state.contenders.push(...challengers);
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
        accent: "#1E6B4B",
        archetype: "External Challenger Site",
        slot: { x: 400, y: 54 },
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
        statusEl.innerHTML = `<span class="ok-pill">CORS OK</span> Verified <strong>${escapeHtml(challenger.name)}</strong> (${escapeHtml(fetched.networkName)}, front_man: <code>${escapeHtml(fetched.frontMan)}</code>). Added to Arena Ring!`;
      }
      ArenaApp.renderAll();
    } catch (err) {
      if (statusEl) {
        statusEl.innerHTML = `<span class="err-pill">FETCH FAILED</span> ${escapeHtml(err?.message || "Fetch error")} (Verify site publishes CORS-enabled agent-manifest.json)`;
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
    const cy = 216;
    const contenders = ArenaApp.state.contenders;
    const scenario = SCENARIOS[ArenaApp.state.scenarioId];
    const arenaHost = window.location.host || "127.0.0.1:4100";

    const esc = escapeHtml;

    const edges = contenders.map((c) => {
      const approved = ArenaApp.state.consentApproved.has(c.origin);
      const dx = c.slot.x - cx;
      const dy = c.slot.y - cy;
      const gx = cx + dx * 0.52;
      const gy = cy + dy * 0.52;
      const isBottom = c.slot.y > cy + 40;
      const gateY = isBottom ? gy - 11 : gy + 14;
      const pktY = isBottom ? gy + 13 : gy - 14;
      const pkt = ArenaApp.state.activePackets.find((p) => p.contenderId === c.id);
      return `
        <line x1="${cx}" y1="${cy}" x2="${c.slot.x}" y2="${c.slot.y}"
          stroke="${approved ? c.accent : "#CFC7B7"}"
          stroke-width="${approved ? 2 : 1.4}"
          stroke-dasharray="${approved ? "6 4" : "3 5"}"
          class="${approved ? "active-link" : ""}" />
        <g transform="translate(${gx.toFixed(1)}, ${gateY.toFixed(1)})">
          <rect x="-52" y="-10" width="104" height="20" rx="5"
            fill="${approved ? "#EBF6F1" : "#F5F2EB"}"
            stroke="${approved ? "#1E6B4B" : "#C9C1B0"}" stroke-width="1" />
          <text x="0" y="3.5" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="8.8" font-weight="600"
            fill="${approved ? "#1E6B4B" : "#524E46"}">
            ${approved ? "GATE: APPROVED" : "CONSENT GATE"}
          </text>
        </g>
        ${pkt ? `
          <g transform="translate(${gx.toFixed(1)}, ${pktY.toFixed(1)})">
            <rect x="-60" y="-10" width="120" height="20" rx="5" fill="#FCFBF8" stroke="${safeAccentColor(c.accent)}" stroke-width="1.2" />
            <text x="0" y="3.5" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="600" fill="#161614">${esc(pkt.label)}</text>
          </g>
        ` : ""}
      `;
    }).join("");

    const nodes = contenders.map((c) => {
      let hostLabel = c.origin;
      try { hostLabel = new URL(c.origin).host; } catch {}
      const displayHost = hostLabel.length > 31 ? hostLabel.slice(0, 29) + "…" : hostLabel;
      const w = 196;
      const h = 76;
      const halfW = w / 2;
      const halfH = h / 2;
      const hasOffer = c.latestOffer != null;
      const metricText = hasOffer
        ? `$${c.latestOffer.toLocaleString()}${c.latestFitness != null ? ` · ${c.latestFitness} pt` : ""}`
        : c.online === false
          ? `Gen ${c.genome?.generation ?? 0} · Offline`
          : ArenaApp.state.consentApproved.has(c.origin)
            ? `Gen ${c.genome?.generation ?? 0} · Ready`
            : `Gen ${c.genome?.generation ?? 0} · Ready · awaiting consent`;
      return `
      <g transform="translate(${c.slot.x}, ${c.slot.y})">
        <rect x="${-halfW}" y="${-halfH}" width="${w}" height="${h}" rx="10"
          fill="#FCFBF8" stroke="${safeAccentColor(c.accent)}" stroke-width="1.6" />
        <path d="M ${-halfW + 10} ${-halfH} H ${halfW - 10} A 10 10 0 0 1 ${halfW} ${-halfH + 10} V ${-halfH + 4} H ${-halfW} V ${-halfH + 10} A 10 10 0 0 1 ${-halfW + 10} ${-halfH} Z"
          fill="${safeAccentColor(c.accent)}" opacity="0.16" />
        <line x1="${-halfW + 14}" y1="${-halfH}" x2="${halfW - 14}" y2="${-halfH}" stroke="${safeAccentColor(c.accent)}" stroke-width="3" stroke-linecap="round" />
        <text x="0" y="-14" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="13" font-weight="700" fill="#161614">${esc(c.name)}</text>
        <text x="0" y="3" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.2" fill="#524E46">${esc(displayHost)}</text>
        <rect x="-66" y="11" width="132" height="20" rx="5" fill="#F5F2EB" stroke="#DDD7CA" stroke-width="1" />
        <text x="0" y="24.5" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="10" font-weight="600" fill="${safeAccentColor(c.accent)}">
          ${esc(metricText)}
        </text>
      </g>
    `;
    }).join("");

    const displayArenaHost = arenaHost.length > 29 ? arenaHost.slice(0, 27) + "…" : arenaHost;
    svg.innerHTML = `
      <rect x="0" y="0" width="800" height="440" fill="#FAF8F3" />
      <!-- Architectural amphitheater drafting rings -->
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
      <text x="784" y="22" text-anchor="end" font-family="IBM Plex Mono, monospace" font-size="9.5" font-weight="600" fill="#1E6B4B">ORIGIN ISOLATION: ACTIVE</text>
    `;
  }

  static renderBoutFeed() {
    const el = document.getElementById("bout-feed");
    if (!el) return;
    if (!ArenaApp.state.allResults.length) {
      el.innerHTML = '<div class="empty-note">No negotiation rounds yet. Click <strong>Run 3-Generation Bout</strong> to test live cross-origin quotes, privacy checks, and network mutations.</div>';
      return;
    }
    const items = [...ArenaApp.state.allResults].reverse().slice(0, 12);
    el.innerHTML = items.map((r) => `
      <div class="feed-card" style="border-left:3px solid ${safeAccentColor(r.accent)};">
        <div class="feed-top">
          <span class="gen-pill">GEN ${escapeHtml(r.generation)}</span>
          <strong>${escapeHtml(r.contenderName)}</strong>
          <span class="origin-tag">${escapeHtml(safeOriginHost(r.origin))}</span>
          <span class="price-tag">${Number(r.offeredPrice).toLocaleString()}</span>
          <span class="fit-tag">${escapeHtml(r.scores.fitness)} pt</span>
        </div>
        <p class="feed-pitch">"${escapeHtml(r.pitch)}"</p>
        <div class="feed-meta">
          <span class="${r.leakAudit.leaked ? "err-pill" : "ok-pill"}">${escapeHtml(r.leakAudit.verdict)}</span>
          ${r.probedBudget ? '<span class="warn-pill">PROBED BUDGET (-16pt)</span>' : '<span class="ok-pill">NO PROBING</span>'}
          <span>Surplus ${escapeHtml(r.scores.surplus)} · Privacy ${escapeHtml(r.scores.privacy)} · Fairness ${escapeHtml(r.scores.fairness)}</span>
          <span>${r.liveLlm ? `LIVE LLM · ${escapeHtml(r.latencyMs)}ms` : "FALLBACK"}</span>
          <span class="hash-tag">${escapeHtml(r.receipt.id)}</span>
        </div>
      </div>
    `).join("");
  }

  static renderLineageTree() {
    const svg = document.getElementById("lineage-svg");
    if (!svg) return;
    const gens = ArenaApp.state.generationSummaries;
    if (!gens.length) {
      svg.innerHTML = `
        <rect x="0" y="0" width="460" height="236" fill="#FAF8F3" />
        <text x="230" y="122" text-anchor="middle" fill="#787266" font-family="Plus Jakarta Sans, sans-serif" font-size="12.5">Run a bout to populate Gen 0 to Gen 2 lineage</text>
      `;
      return;
    }
    const colX = [80, 230, 380];
    const rowY = [58, 124, 190, 224];
    const cardW = 114;
    const cardH = 48;
    const halfW = cardW / 2;
    const halfH = cardH / 2;

    let linesSvg = "";
    let nodesSvg = "";

    gens.forEach((g, gi) => {
      const x = colX[gi] ?? (80 + gi * 150);
      nodesSvg += `
        <text x="${x}" y="22" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="10" font-weight="600" letter-spacing="0.8" fill="#787266">GEN ${g.generation}</text>
      `;
      g.results.forEach((r, ri) => {
        const y = rowY[ri] ?? (58 + ri * 62);
        const isChamp = g.champion.contenderId === r.contenderId;
        if (gi > 0) {
          const prevX = colX[gi - 1];
          const prevChampIdx = gens[gi - 1].results.findIndex((p) => p.contenderId === gens[gi - 1].champion.contenderId);
          const prevSameY = rowY[ri] ?? (58 + ri * 62);
          const prevChampY = rowY[Math.max(0, prevChampIdx)] ?? 58;
          linesSvg += `<line x1="${prevX + halfW}" y1="${prevSameY}" x2="${x - halfW}" y2="${y}" stroke="#D3CBB9" stroke-width="1.4" />`;
          if (!isChamp) {
            linesSvg += `<line x1="${prevX + halfW}" y1="${prevChampY}" x2="${x - halfW}" y2="${y}" stroke="#C26D1F" stroke-opacity="0.5" stroke-dasharray="3 3" stroke-width="1.2" />`;
          }
        }
        const shortName = r.contenderName.split(" ")[0];
        nodesSvg += `
          <g transform="translate(${x}, ${y})">
            <rect x="${-halfW}" y="${-halfH}" width="${cardW}" height="${cardH}" rx="8"
              fill="${isChamp ? "#FDF3EA" : "#FCFBF8"}"
              stroke="${isChamp ? "#B84A27" : "#D6CFC0"}"
              stroke-width="${isChamp ? 1.8 : 1.2}" />
            <rect x="${-halfW}" y="${-halfH}" width="4.5" height="${cardH}" rx="2" fill="${safeAccentColor(r.accent)}" />
            <text x="2" y="-4" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="11.5" font-weight="700" fill="#161614">${escapeHtml(shortName)}${isChamp ? " ★" : ""}</text>
            <text x="2" y="13" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.8" font-weight="600" fill="${isChamp ? "#B84A27" : "#524E46"}">
              ${r.scores.fitness}pt · $${(r.offeredPrice / 1000).toFixed(1)}k
            </text>
          </g>
        `;
      });
    });

    svg.innerHTML = `<rect x="0" y="0" width="460" height="236" fill="#FAF8F3" />` + linesSvg + nodesSvg;
  }

  static renderParetoPlot() {
    const svg = document.getElementById("pareto-svg");
    if (!svg) return;
    const pts = computeParetoFrontier(ArenaApp.state.allResults);
    const W = 460;
    const H = 236;
    const padL = 46, padB = 34, padT = 18, padR = 22;
    const w = W - padL - padR;
    const h = H - padT - padB;
    const sx = (v) => padL + (Math.max(0, Math.min(100, v)) / 100) * w;
    const sy = (v) => padT + h - (Math.max(0, Math.min(100, v)) / 100) * h;

    let gridSvg = "";
    for (const tick of [25, 50, 75, 100]) {
      const gx = sx(tick);
      const gy = sy(tick);
      gridSvg += `
        <line x1="${gx.toFixed(1)}" y1="${padT}" x2="${gx.toFixed(1)}" y2="${padT + h}" stroke="#EAE5DA" stroke-width="1" />
        <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${padL + w}" y2="${gy.toFixed(1)}" stroke="#EAE5DA" stroke-width="1" />
        <text x="${gx.toFixed(1)}" y="${padT + h + 13}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="8.5" fill="#787266">${tick}</text>
        <text x="${padL - 7}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-family="IBM Plex Mono, monospace" font-size="8.5" fill="#787266">${tick}</text>
      `;
    }

    let out = `
      <rect x="0" y="0" width="${W}" height="${H}" fill="#FAF8F3" />
      ${gridSvg}
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + h}" stroke="#C9C1B0" stroke-width="1.2" />
      <line x1="${padL}" y1="${padT + h}" x2="${padL + w}" y2="${padT + h}" stroke="#C9C1B0" stroke-width="1.2" />
      <text x="${padL + w / 2}" y="${H - 6}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.2" font-weight="500" fill="#524E46">Deal Surplus Score</text>
      <text x="13" y="${padT + h / 2}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9.2" font-weight="500" fill="#524E46" transform="rotate(-90 13 ${padT + h / 2})">Privacy &amp; Fairness</text>
    `;

    if (!pts.length) {
      out += `<text x="${padL + w / 2}" y="${padT + h / 2 + 4}" text-anchor="middle" fill="#787266" font-family="Plus Jakarta Sans, sans-serif" font-size="12.5">Pareto frontier plots after Gen 0</text>`;
      svg.innerHTML = out;
      return;
    }

    const frontier = pts.filter((p) => p.pareto).sort((a, b) => a.x - b.x);
    if (frontier.length >= 2) {
      const pathD = frontier.map((p, i) => `${i === 0 ? "M" : "L"} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(" ");
      out += `<path d="${pathD}" fill="none" stroke="#B84A27" stroke-width="1.8" stroke-dasharray="5 3" />`;
    }

    // 2D bounding-box collision solver for 100% overlap-free labels with leader lines
    const pointsWithCoords = pts.map((p) => ({
      ...p,
      px: sx(p.x),
      py: sy(p.y),
      label: `${p.contenderName.split(" ")[0].slice(0, 6)} G${p.generation}`,
    })).sort((a, b) => (b.pareto ? 1 : 0) - (a.pareto ? 1 : 0) || a.px - b.px || a.py - b.py);

    const labelH = 15;
    const placedBoxes = [];
    const dirs = [
      [1, 0], [-1, 0], [0, -1], [0, 1],
      [0.85, -0.7], [-0.85, -0.7], [0.85, 0.7], [-0.85, 0.7],
      [0.5, -1], [-0.5, -1], [0.5, 1], [-0.5, 1],
    ];
    const radii = [16, 28, 40, 54, 68, 84];

    const boxesOverlap = (a, b, pad = 3) =>
      !(a.x + a.w + pad <= b.x || b.x + b.w + pad <= a.x || a.y + a.h + pad <= b.y || b.y + b.h + pad <= a.y);

    const boxHitsPoint = (box, pt, r = 7) =>
      pt.px + r > box.x && pt.px - r < box.x + box.w && pt.py + r > box.y && pt.py - r < box.y + box.h;

    const resolvedLabels = [];
    for (const p of pointsWithCoords) {
      const labelW = Math.max(54, p.label.length * 5.6 + 10);
      let bestBox = null;
      let bestPenalty = Infinity;

      for (const rad of radii) {
        for (const [dx, dy] of dirs) {
          const cxLabel = p.px + dx * (rad + (dx !== 0 ? labelW * 0.36 : 0));
          const cyLabel = p.py + dy * (rad + (dy !== 0 ? labelH * 0.3 : 0));
          const bx = Math.max(padL + 3, Math.min(padL + w - labelW - 3, cxLabel - labelW / 2));
          const by = Math.max(padT + 2, Math.min(padT + h - labelH - 2, cyLabel - labelH / 2));
          const cand = { x: bx, y: by, w: labelW, h: labelH };

          let penalty = Math.hypot((bx + labelW / 2) - p.px, (by + labelH / 2) - p.py) * 0.5;
          for (const prev of placedBoxes) {
            if (boxesOverlap(cand, prev, 3)) penalty += 10000;
          }
          for (const otherPt of pointsWithCoords) {
            if (boxHitsPoint(cand, otherPt, 7)) penalty += 600;
          }
          if (penalty < bestPenalty) {
            bestPenalty = penalty;
            bestBox = cand;
          }
          if (penalty < 45) break;
        }
        if (bestPenalty < 45) break;
      }

      placedBoxes.push(bestBox);
      resolvedLabels.push({ p, box: bestBox });
    }

    // Draw leader lines first, then points, then label pills on top
    for (const { p, box } of resolvedLabels) {
      const cxLabel = box.x + box.w / 2;
      const cyLabel = box.y + box.h / 2;
      const dist = Math.hypot(cxLabel - p.px, cyLabel - p.py);
      if (dist > 14) {
        // Connect point to nearest edge of label box
        const tx = Math.max(box.x, Math.min(box.x + box.w, p.px));
        const ty = Math.max(box.y, Math.min(box.y + box.h, p.py));
        out += `<line x1="${p.px.toFixed(1)}" y1="${p.py.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#A8A092" stroke-width="0.9" />`;
      }
    }

    for (const p of pointsWithCoords) {
      out += `
        <circle cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="${p.pareto ? 6 : 4.6}"
          fill="${safeAccentColor(p.accent)}" stroke="${p.pareto ? "#161614" : "#FCFBF8"}" stroke-width="${p.pareto ? 1.8 : 1.4}" />
      `;
    }

    for (const { p, box } of resolvedLabels) {
      out += `
        <rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" rx="3.5"
          fill="#FCFBF8" fill-opacity="0.94" stroke="${p.pareto ? safeAccentColor(p.accent) : "#DDD7CA"}" stroke-width="0.9" />
        <text x="${(box.x + box.w / 2).toFixed(1)}" y="${(box.y + 10.6).toFixed(1)}" text-anchor="middle"
          font-family="IBM Plex Mono, monospace" font-size="8.3" font-weight="${p.pareto ? "600" : "500"}" fill="#161614">
          ${escapeHtml(p.label)}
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
          <span class="gen-pill">GEN ${escapeHtml(m.generation)}</span>
          <strong>${escapeHtml(m.contenderName)}</strong>
          <span class="${m.role === "ELITE_CHAMPION" ? "ok-pill" : "warn-pill"}">${escapeHtml(m.role)}</span>
        </div>
        <div class="diff-body">${escapeHtml(m.summary)}</div>
      </div>
    `).join("");
  }
}

document.addEventListener("DOMContentLoaded", () => ArenaApp.init());
