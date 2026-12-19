import { ArenaApp } from "./arena-app.js";

export class AssistantMount {
  static GREETING = "Hi, I am the Arena Referee. I can check the connected vendor sites, ask them for quotes across origins, review privacy leak checks, mutate agent parameters, or settle a contract once you confirm.";

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      const defaultReview = booted.engine.onActionConfirm;
      const defaultConsent = booted.engine.onConsent;

      booted.engine.onActionConfirm = async (items) => {
        if (items.length === 1 && items[0].action === "settle_contract") {
          return AssistantMount.openSettleDialog(items[0]);
        }
        return defaultReview(items);
      };

      booted.engine.onConsent = async (info) => {
        const decision = await defaultConsent(info);
        if ((decision === "allow" || decision === "always") && info?.origin) {
          ArenaApp.state.consentApproved.add(info.origin);
          ArenaApp.renderArenaRing();
        }
        return decision;
      };

      if (status) {
        status.textContent = "Neuro SAN runtime ready. Hosted model active (/api/v1); switch to your own key or Otari in AI model settings.";
      }
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) first.textContent = AssistantMount.GREETING;
      return booted.engine;
    } catch (err) {
      if (status) status.textContent = "Assistant runtime failed to boot.";
      console.error("Arena runtime boot failed:", err);
      return null;
    }
  }

  static openSettleDialog(item) {
    return new Promise((resolve) => {
      const dlg = document.getElementById("settle-confirm-dialog");
      const body = document.getElementById("settle-dialog-body");
      const okBtn = document.getElementById("settle-confirm-btn");
      const noBtn = document.getElementById("settle-decline-btn");
      if (!dlg || !body || !okBtn || !noBtn) {
        resolve(window.confirm(`Settle irreversible contract with ${item.arguments?.contender_id} for $${item.arguments?.offered_price_usd}?`));
        return;
      }
      const a = item.arguments || {};
      body.textContent = `Settle binding contract with ${a.contender_id || "contender"} for $${Number(a.offered_price_usd || 0).toLocaleString()} USD (Receipt: ${a.receipt_id || "latest"})? This action is irreversible.`;
      const cleanup = (ans) => {
        okBtn.onclick = null;
        noBtn.onclick = null;
        dlg.oncancel = null;
        if (dlg.open) dlg.close();
        resolve(ans);
      };
      okBtn.onclick = () => cleanup(true);
      noBtn.onclick = () => cleanup(false);
      dlg.oncancel = (e) => { e.preventDefault(); cleanup(false); };
      dlg.showModal();
    });
  }
}

document.addEventListener("DOMContentLoaded", () => AssistantMount.start());
