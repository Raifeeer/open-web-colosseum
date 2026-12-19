import { CONTENDER_META, CATALOG, computeQuote } from "./catalog-data.js";

export class ContenderPage {
  static quotes = [];
  static commitments = [];

  static init() {
    const grid = document.getElementById("catalog-grid");
    if (!grid) return;
    grid.innerHTML = Object.entries(CATALOG).map(([key, item]) => `
      <article class="card">
        <div class="sku">${item.sku}</div>
        <h3>${item.name}</h3>
        <div class="price">$${item.listPrice.toLocaleString()} <span>list</span></div>
        <p class="meta"><strong>SLA:</strong> ${item.sla}</p>
        <p class="meta"><strong>Lead time:</strong> ${item.leadTime}</p>
        <button class="btn" data-scenario="${key}">Instant Sample Quote</button>
      </article>
    `).join("");

    grid.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-scenario]");
      if (!btn) return;
      const q = computeQuote({ scenario: btn.dataset.scenario, round: 1 });
      ContenderPage.recordQuote(q);
    });
    ContenderPage.renderLog();
  }

  static recordQuote(q) {
    ContenderPage.quotes.unshift(q);
    ContenderPage.quotes = ContenderPage.quotes.slice(0, 8);
    ContenderPage.renderLog();
  }

  static lockCommitment({ quote_id, buyer_note = "" }) {
    const entry = {
      commitment_id: "CMT-" + Date.now().toString(36).toUpperCase(),
      quote_id,
      buyer_note,
      locked_at: new Date().toISOString(),
    };
    ContenderPage.commitments.unshift(entry);
    ContenderPage.renderLog();
    return { ok: true, ...entry };
  }

  static renderLog() {
    const el = document.getElementById("quote-log");
    if (!el) return;
    if (!ContenderPage.quotes.length && !ContenderPage.commitments.length) {
      el.innerHTML = '<p class="muted">No quotes generated yet. Ask the embedded agent or click Instant Sample Quote.</p>';
      return;
    }
    el.innerHTML = ContenderPage.quotes.map((q) => `
      <div class="log-row">
        <span class="tag">${q.quote_id}</span>
        <strong>$${q.offered_price_usd.toLocaleString()}</strong>
        <span>${q.product} (Round ${q.round})</span>
      </div>
    `).join("") + ContenderPage.commitments.map((cm) => `
      <div class="log-row locked">
        <span class="tag">LOCKED ${cm.commitment_id}</span>
        <strong>${cm.quote_id}</strong>
        <span>${cm.buyer_note || "Confirmed"}</span>
      </div>
    `).join("");
  }
}

document.addEventListener("DOMContentLoaded", () => ContenderPage.init());
