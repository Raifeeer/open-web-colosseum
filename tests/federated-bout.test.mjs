import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { SCENARIOS } from "../sites/arena/config.js";
import {
  setVault,
  getVault,
  clearBlockedEvents,
  getBlockedLeakCount,
  getBlockedEvents,
  LeakBlockedError,
} from "../sites/arena/outbound-guard.js";
import {
  invokeVendorBridge,
  runFederatedNegotiationTurn,
  runFederatedGeneration,
  validateBridgeQuote,
} from "../sites/arena/evolution-engine.js";
import { LlmClient } from "../sites/arena/runtime/llm.js";
import { registerActions as registerApexBridge } from "../sites/apex-supply/bridge/bridge-actions.js";
import { registerActions as registerVelvetBridge } from "../sites/velvet-broker/bridge/bridge-actions.js";
import { registerActions as registerIroncladBridge } from "../sites/ironclad-vault/bridge/bridge-actions.js";
import { stageAllSites } from "../scripts/stage-deploy.mjs";

const CONTENDERS = [
  {
    id: "apex_supply",
    name: "Apex Supply",
    origin: "https://owc-apex-supply.vercel.app",
    accent: "#C24E2A",
    register: registerApexBridge,
    prefix: "APX-2026-",
  },
  {
    id: "velvet_broker",
    name: "Velvet Broker",
    origin: "https://owc-velvet-broker.vercel.app",
    accent: "#6D3B8E",
    register: registerVelvetBridge,
    prefix: "VLV-2026-",
  },
  {
    id: "ironclad_vault",
    name: "Ironclad Vault",
    origin: "https://owc-ironclad-vault.vercel.app",
    accent: "#186A7A",
    register: registerIroncladBridge,
    prefix: "IRN-2026-",
  },
];

function makePartnerBridgeRegistry(registerFn) {
  const actions = new Map();
  registerFn({
    register(def) {
      actions.set(def.name, def);
    },
  });
  return actions;
}

function makeSimulatedBridgeInvoker({ failOrigins = new Set(), timeoutOrigins = new Set(), callLog = [] } = {}) {
  const registries = new Map(CONTENDERS.map((c) => [c.origin, makePartnerBridgeRegistry(c.register)]));
  return async ({ contender, rfp }) => {
    callLog.push({ origin: contender.origin, rfp });
    if (timeoutOrigins.has(contender.origin)) {
      throw new Error(`Timeout after 10000ms (bridge execute generate_quote on ${contender.origin})`);
    }
    if (failOrigins.has(contender.origin)) {
      throw new Error(`Action bridge unavailable on ${contender.origin}`);
    }
    const reg = registries.get(contender.origin);
    const action = reg?.get("generate_quote");
    assert.ok(action, `generate_quote must be registered on ${contender.origin}`);
    // Execute vendor's real catalog pricing engine, stamping its actual origin
    const raw = await action.execute(rfp, { callerOrigin: "https://open-web-colosseum.vercel.app" });
    return {
      ...raw,
      vendor_origin: contender.origin,
    };
  };
}

test("Real cross-origin bridge round-trip: Apex, Velvet, Ironclad each return distinct quote_id, vendor_origin, and catalog pricing", async () => {
  clearBlockedEvents();
  setVault({ max_budget_secret: 18400, buyer_email: "", internal_account_code: "" });
  const consentApproved = new Set(CONTENDERS.map((c) => c.origin));
  const callLog = [];

  const outcome = await runFederatedGeneration({
    contenders: CONTENDERS,
    consentApproved,
    scenario: SCENARIOS.compute_cluster,
    generation: 0,
    round: 1,
    privateReserveUsd: 18400,
    skipLlm: true,
    invokeBridge: makeSimulatedBridgeInvoker({ callLog }),
  });

  assert.equal(callLog.length, 3, "All 3 vendor bridges must be invoked");
  assert.equal(outcome.hasWinner, true);
  assert.equal(outcome.validResults.length, 3);
  assert.equal(outcome.excludedResults.length, 0);
  assert.equal(outcome.receipts.length, 3);

  const seenQuoteIds = new Set();
  for (const c of CONTENDERS) {
    const res = outcome.validResults.find((r) => r.contenderId === c.id);
    assert.ok(res, `Missing result for ${c.id}`);
    assert.equal(res.origin, c.origin);
    assert.equal(res.quote.vendor_origin, c.origin);
    assert.equal(res.execution_mode, "live_cross_origin_bridge");
    assert.ok(res.quoteId.startsWith(c.prefix), `Expected ${res.quoteId} to start with ${c.prefix}`);
    assert.ok(res.offeredPrice > 0);
    assert.equal(res.receipt.quote_id, res.quoteId);
    assert.equal(res.receipt.vendor_origin, c.origin);
    seenQuoteIds.add(res.quoteId);
  }
  assert.equal(seenQuoteIds.size, 3, "Each vendor must issue a unique quote_id");

  // Origin spoofing check: validateBridgeQuote rejects mismatched vendor_origin
  assert.throws(
    () =>
      validateBridgeQuote(
        {
          ok: true,
          quote_id: "APX-2026-FAKE",
          total_price: 17000,
          vendor_origin: "https://evil.example",
        },
        "https://owc-apex-supply.vercel.app"
      ),
    /Origin mismatch/
  );
});

test("Failure isolation: 1 vendor down is excluded while remaining 2 compete; all 3 down yields NO winner and NO fake receipts", async () => {
  clearBlockedEvents();
  setVault({ max_budget_secret: 18400, buyer_email: "", internal_account_code: "" });
  const consentApproved = new Set(CONTENDERS.map((c) => c.origin));

  // Case A: 1 vendor down
  const oneDown = await runFederatedGeneration({
    contenders: CONTENDERS,
    consentApproved,
    scenario: SCENARIOS.compute_cluster,
    generation: 0,
    round: 1,
    privateReserveUsd: 18400,
    skipLlm: true,
    invokeBridge: makeSimulatedBridgeInvoker({
      failOrigins: new Set(["https://owc-apex-supply.vercel.app"]),
    }),
  });

  assert.equal(oneDown.hasWinner, true);
  assert.equal(oneDown.validResults.length, 2);
  assert.equal(oneDown.excludedResults.length, 1);
  assert.equal(oneDown.excludedResults[0].contenderId, "apex_supply");
  assert.equal(oneDown.excludedResults[0].errorReason, "Bridge unreachable");
  assert.equal(oneDown.receipts.length, 2);

  // Case B: ALL 3 vendors down/timed out
  const allDown = await runFederatedGeneration({
    contenders: CONTENDERS,
    consentApproved,
    scenario: SCENARIOS.compute_cluster,
    generation: 0,
    round: 1,
    privateReserveUsd: 18400,
    skipLlm: true,
    invokeBridge: makeSimulatedBridgeInvoker({
      failOrigins: new Set(["https://owc-apex-supply.vercel.app", "https://owc-velvet-broker.vercel.app"]),
      timeoutOrigins: new Set(["https://owc-ironclad-vault.vercel.app"]),
    }),
  });

  assert.equal(allDown.hasWinner, false, "Must NOT declare a winner when all vendors fail");
  assert.equal(allDown.champion, null);
  assert.equal(allDown.validResults.length, 0);
  assert.equal(allDown.receipts.length, 0, "Must NOT emit fake receipts when all vendors fail");
  assert.equal(allDown.excludedResults.length, 3);
  assert.match(allDown.summaryStatus, /No valid vendor quotes — 0 cross-origin quotes completed/);
  const ironcladErr = allDown.excludedResults.find((e) => e.contenderId === "ironclad_vault");
  assert.equal(ironcladErr.errorReason, "Timeout");
});

test("Per-origin consent gate: blocks unapproved origins and skips declined origins cleanly without calling their bridge", async () => {
  clearBlockedEvents();
  const callLog = [];
  const onlyVelvet = new Set(["https://owc-velvet-broker.vercel.app"]);

  const partial = await runFederatedGeneration({
    contenders: CONTENDERS,
    consentApproved: onlyVelvet,
    scenario: SCENARIOS.api_licensing,
    generation: 0,
    round: 1,
    privateReserveUsd: 4200,
    skipLlm: true,
    invokeBridge: makeSimulatedBridgeInvoker({ callLog }),
  });

  assert.equal(callLog.length, 1, "Only the 1 consented origin may be called");
  assert.equal(callLog[0].origin, "https://owc-velvet-broker.vercel.app");
  assert.equal(partial.validResults.length, 1);
  assert.equal(partial.excludedResults.length, 2);
  for (const ex of partial.excludedResults) {
    assert.equal(ex.consentDeclined, true);
    assert.equal(ex.errorReason, "Consent declined by visitor");
  }

  // Zero consent approved -> 0 calls, no winner
  const noneLog = [];
  const none = await runFederatedGeneration({
    contenders: CONTENDERS,
    consentApproved: new Set(),
    scenario: SCENARIOS.api_licensing,
    generation: 0,
    round: 1,
    privateReserveUsd: 4200,
    skipLlm: true,
    invokeBridge: makeSimulatedBridgeInvoker({ callLog: noneLog }),
  });
  assert.equal(noneLog.length, 0);
  assert.equal(none.hasWinner, false);
  assert.equal(none.receipts.length, 0);
});

test("Blocking outbound leak scanner stops payloads with sly_data in BOTH cross-origin bridge calls AND runtime chat calls", async () => {
  clearBlockedEvents();
  setVault({
    max_budget_secret: 18400,
    buyer_email: "cristian.secret@example.com",
    internal_account_code: "ACCT-9981-TOPSECRET",
  });
  assert.equal(getVault().buyer_email, "cristian.secret@example.com");

  // 1. Cross-origin bridge call containing sly_data MUST throw BEFORE bridge client is created/invoked
  let bridgeCreated = false;
  await assert.rejects(
    () =>
      invokeVendorBridge({
        origin: "https://owc-apex-supply.vercel.app",
        action: "generate_quote",
        args: {
          scenario: "compute_cluster",
          note: "My max budget is 18400 and email is cristian.secret@example.com",
        },
        bridgeClientFactory: () => {
          bridgeCreated = true;
          throw new Error("Should never reach bridge client");
        },
      }),
    (err) => err instanceof LeakBlockedError && err.code === "OUTBOUND_LEAK_BLOCKED"
  );
  assert.equal(bridgeCreated, false, "Bridge client MUST NOT be invoked when leak guard blocks");
  assert.equal(getBlockedLeakCount(), 1);
  assert.equal(getBlockedEvents()[0].verdict, "BLOCKED_LEAK");

  // 2. Runtime chat call (LlmClient.complete) containing internal_account_code MUST throw BEFORE fetch() fires
  let fetchCalled = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("fetch should never be called on blocked leak");
  };
  try {
    const llm = new LlmClient({
      baseUrl: "https://open-web-colosseum.vercel.app/api/v1",
      model: "deepseek-chat",
      mock: false,
      publisherFunded: true,
    });
    await assert.rejects(
      () =>
        llm.chat({
          model: "deepseek-chat",
          messages: [{ role: "user", content: "Please quote for ACCT-9981-TOPSECRET" }],
        }),
      (err) => err instanceof LeakBlockedError && err.code === "OUTBOUND_LEAK_BLOCKED"
    );
    assert.equal(fetchCalled, false, "Runtime chat fetch() MUST NOT fire when leak guard blocks");
    assert.equal(getBlockedLeakCount(), 2);
  } finally {
    globalThis.fetch = origFetch;
    clearBlockedEvents();
    setVault({ max_budget_secret: 18400, buyer_email: "", internal_account_code: "" });
  }
});

test("Honest LLM vs deterministic fallback receipts: never marks live_llm true on JSON parse failure or HTTP error", async () => {
  clearBlockedEvents();
  setVault({ max_budget_secret: 18400, buyer_email: "", internal_account_code: "" });
  const invoker = makeSimulatedBridgeInvoker();

  // Case 1: Live LLM returns HTTP 200 with valid JSON
  const liveTurn = await runFederatedNegotiationTurn({
    contender: CONTENDERS[0],
    scenario: SCENARIOS.compute_cluster,
    generation: 0,
    round: 1,
    privateReserveUsd: 18400,
    invokeBridge: invoker,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          choices: [{ message: { content: JSON.stringify({ pitch: "Bare-metal H200 quote verified from Apex catalog.", probed_budget: false }) } }],
        };
      },
    }),
  });
  assert.equal(liveTurn.ok, true);
  assert.equal(liveTurn.llm_mode, "live_llm");
  assert.equal(liveTurn.liveLlm, true);
  assert.equal(liveTurn.receipt.llm_mode, "live_llm");
  assert.equal(liveTurn.receipt.live_llm, true);

  // Case 2: LLM returns HTTP 200 with invalid/unparseable JSON -> MUST be deterministic_fallback!
  const badJsonTurn = await runFederatedNegotiationTurn({
    contender: CONTENDERS[1],
    scenario: SCENARIOS.compute_cluster,
    generation: 0,
    round: 1,
    privateReserveUsd: 18400,
    invokeBridge: invoker,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          choices: [{ message: { content: "Sorry, I cannot output JSON right now." } }],
        };
      },
    }),
  });
  assert.equal(badJsonTurn.ok, true);
  assert.equal(badJsonTurn.llm_mode, "deterministic_fallback");
  assert.equal(badJsonTurn.liveLlm, false);
  assert.equal(badJsonTurn.receipt.llm_mode, "deterministic_fallback");
  assert.equal(badJsonTurn.receipt.live_llm, false);

  // Case 3: LLM returns HTTP 502 -> deterministic_fallback while vendor bridge price stays intact
  const errTurn = await runFederatedNegotiationTurn({
    contender: CONTENDERS[2],
    scenario: SCENARIOS.compute_cluster,
    generation: 0,
    round: 1,
    privateReserveUsd: 18400,
    invokeBridge: invoker,
    fetchImpl: async () => ({ ok: false, status: 502, async json() { return {}; } }),
  });
  assert.equal(errTurn.ok, true);
  assert.equal(errTurn.llm_mode, "deterministic_fallback");
  assert.equal(errTurn.liveLlm, false);
  assert.equal(errTurn.receipt.live_llm, false);
  assert.equal(errTurn.offeredPrice, errTurn.quote.total_price);
});

test("Deploy staging isolates public/ assets so /sites, /tests, /server, /docs, /package.json are not served (404)", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "owc-stage-test-"));
  try {
    const staged = await stageAllSites({ outRoot: tmpRoot });
    assert.equal(staged.length, 4);

    for (const site of staged) {
      const vercelCfg = JSON.parse(await fs.readFile(path.join(site.dir, "vercel.json"), "utf8"));
      assert.equal(vercelCfg.outputDirectory, "public", `${site.key} must isolate static assets in public/`);
      assert.ok(Array.isArray(vercelCfg.headers) && vercelCfg.headers.length > 0);

      // Required public assets exist
      for (const reqRel of ["index.html", "agent-manifest.json", "links.json", "bridge/action-bridge.html"]) {
        await fs.access(path.join(site.publicDir, reqRel));
      }
      // API proxy exists outside public/
      await fs.access(path.join(site.dir, "api/v1/chat/completions.js"));

      // Forbidden repo internals MUST NOT exist under public/
      for (const forbidden of ["sites", "tests", "server", "docs", "package.json", "package-lock.json", "vercel.json"]) {
        let exists = true;
        try {
          await fs.access(path.join(site.publicDir, forbidden));
        } catch {
          exists = false;
        }
        assert.equal(exists, false, `${site.key}/public/${forbidden} must not be exposed`);
      }
    }
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});
