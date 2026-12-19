export class AssistantMount {
  static GREETING = "Hello! I am Ironclad Vault's Open Agentic Web negotiator (Privacy-Hardened Sealed Quoter). Ask me for our catalog, a live quote, or a counter-offer.";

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
      booted.engine.onActionConfirm = async (items) => {
        if (items.length === 1 && items[0].action === "lock_commitment") {
          return AssistantMount.openCommitDialog(items[0]);
        }
        return defaultReview(items);
      };
      if (status) status.textContent = "Publisher-funded Neuro SAN runtime connected (0-click ready; BYOK & Otari supported in AI model settings).";
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) first.textContent = AssistantMount.GREETING;
      return booted.engine;
    } catch (err) {
      if (status) status.textContent = "Assistant failed to boot.";
      console.error(err);
      return null;
    }
  }

  static openCommitDialog(item) {
    return new Promise((resolve) => {
      const dlg = document.getElementById("commit-confirm-dialog");
      const body = document.getElementById("commit-dialog-body");
      const okBtn = document.getElementById("commit-confirm-btn");
      const noBtn = document.getElementById("commit-decline-btn");
      body.textContent = `Lock binding commercial commitment for quote ${item.arguments?.quote_id || ""}? This action is irreversible.`;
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
