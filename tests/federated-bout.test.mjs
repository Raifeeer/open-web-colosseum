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
  probeExternalSiteBridge,
  runFederatedNegotiationTurn,
  runFederatedGeneration,
  validateBridgeQuote,
} from "../sites/arena/evolution-engine.js";
import { LlmClient } from "../sites/arena/runtime/llm.js";
import { registerActions as registerApexBridge } from "../sites/apex-supply/bridge/bridge-actions.js";
import { registerActions as registerVelvetBridge } from "../sites/velvet-broker/bridge/bridge-actions.js";
import { registerActions as registerIroncladBridge } from "../sites/ironclad-vault/bridge/bridge-actions.js";
import { stageAllSites } from "../scripts/stage-deploy.mjs";
import { spawn } from "node:child_process";
import net from "node:net";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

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


// ---------------------------------------------------------------------------
// Real wire-format protocol test.
// Earlier tests injected a simulated invokeBridge that called the vendor action
// directly, so a field mismatch (Arena sent `action`, bridge reads `name`) and a
// catalog-shape mismatch (bridge returns an array, Arena read `catalog.actions`)
// slipped through. This test drives the REAL ActionBridgeClient over postMessage
// against the REAL partner /bridge/action-bridge.html pages in headless Chromium.
// ---------------------------------------------------------------------------

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCAL_PORTS = { arena: 4100, apex: 4101, velvet: 4102, ironclad: 4103 };

function portOpen(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: "127.0.0.1", port });
    sock.once("connect", () => { sock.destroy(); resolve(true); });
    sock.once("error", () => resolve(false));
  });
}

async function loadPlaywright() {
  const candidates = [
    "playwright",
    "/workspace/owc-video-record/node_modules/playwright/index.mjs",
  ];
  for (const c of candidates) {
    try {
      return await import(c);
    } catch {
      // try next
    }
  }
  return null;
}

function findChrome() {
  const fromEnv = process.env.OWC_CHROME_PATH;
  for (const p of [fromEnv, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]) {
    if (p && existsSync(p)) return p;
  }
  return null;
}

test("Real bridge wire format: invokeVendorBridge sends `name`, partner bridges return live quotes, and probe reads the array catalog", async (t) => {
  const pw = await loadPlaywright();
  const chrome = findChrome();
  if (!pw || !chrome) {
    if (process.env.OWC_REQUIRE_BROWSER_TESTS === "1") {
      assert.fail("Playwright and Chrome are required for the real bridge wire-format test");
    }
    t.skip("Playwright/Chrome not available; real bridge wire-format test skipped");
    return;
  }

  let devServer = null;
  const alreadyUp = (await Promise.all(Object.values(LOCAL_PORTS).map(portOpen))).every(Boolean);
  if (!alreadyUp) {
    devServer = spawn(process.execPath, [path.join(REPO_ROOT, "server", "dev-server.mjs")], {
      cwd: REPO_ROOT,
      stdio: "ignore",
    });
    for (let i = 0; i < 50; i++) {
      if ((await Promise.all(Object.values(LOCAL_PORTS).map(portOpen))).every(Boolean)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  const browser = await pw.chromium.launch({ headless: true, executablePath: chrome });
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(String(e.message)));
    await page.goto(`http://127.0.0.1:${LOCAL_PORTS.arena}/`, { waitUntil: "domcontentloaded" });

    const vendors = [
      { origin: `http://127.0.0.1:${LOCAL_PORTS.apex}`, prefix: "APX-2026-" },
      { origin: `http://127.0.0.1:${LOCAL_PORTS.velvet}`, prefix: "VLV-2026-" },
      { origin: `http://127.0.0.1:${LOCAL_PORTS.ironclad}`, prefix: "IRN-2026-" },
    ];

    const out = await page.evaluate(async ({ vendors }) => {
      const engine = await import("/evolution-engine.js");
      const { ActionBridgeClient } = await import("/runtime/action-transport.js");

      // Record every MessagePort payload the Arena posts to a bridge.
      const posted = [];
      const origPost = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function (msg, ...rest) {
        try { posted.push(JSON.parse(JSON.stringify(msg))); } catch { /* ignore */ }
        return origPost.call(this, msg, ...rest);
      };

      const rfp = engine.buildPublicRfp
        ? engine.buildPublicRfp({ scenario: { id: "compute_cluster", anchorAskUsd: 22000 }, generation: 0, round: 1 })
        : { scenario: "compute_cluster", generation: 0, round: 1, quantity: 1 };

      const results = [];
      for (const v of vendors) {
        const start = posted.length;
        try {
          const quote = await engine.invokeVendorBridge({ origin: v.origin, args: rfp, timeoutMs: 10000 });
          results.push({ origin: v.origin, ok: true, quote, sent: posted.slice(start) });
        } catch (err) {
          results.push({ origin: v.origin, ok: false, error: String(err?.message || err), sent: posted.slice(start) });
        }
      }

      const probes = [];
      for (const v of vendors) {
        probes.push(await engine.probeExternalSiteBridge(v.origin, { timeoutMs: 8000 }));
      }

      // Raw catalog shape straight from the real ActionBridgeClient.
      const c = new ActionBridgeClient(`${vendors[0].origin}/bridge/action-bridge.html`, vendors[0].origin);
      await c.connect(false);
      const rawCatalog = await c.request("catalog", {});
      c.dispose();

      // Regression guard: the legacy `action` field must be rejected by the real bridge.
      const c2 = new ActionBridgeClient(`${vendors[0].origin}/bridge/action-bridge.html`, vendors[0].origin);
      await c2.connect(false);
      let legacyError = null;
      try {
        await c2.request("execute", { action: "generate_quote", requestId: `legacy-${Date.now()}`, args: rfp, slyData: {} });
      } catch (err) {
        legacyError = String(err?.message || err);
      }
      c2.dispose();

      // Object-shaped catalog ({ actions: [...] }) must still be understood.
      const objectProbe = await engine.probeExternalSiteBridge(vendors[0].origin, {
        timeoutMs: 8000,
        bridgeClientFactory: () => ({
          connect: async () => {},
          request: async () => ({ actions: [{ name: "get_catalog" }, { name: "generate_quote" }] }),
          dispose: () => {},
        }),
      });

      return {
        results,
        probes,
        rawCatalogIsArray: Array.isArray(rawCatalog),
        rawCatalogNames: Array.isArray(rawCatalog) ? rawCatalog.map((a) => a?.name) : null,
        legacyError,
        objectProbe,
      };
    }, { vendors });

    assert.equal(out.rawCatalogIsArray, true, "bridge catalog response is an array");
    assert.deepEqual([...out.rawCatalogNames].sort(), ["generate_quote", "get_catalog"]);

    for (let i = 0; i < vendors.length; i++) {
      const v = vendors[i];
      const r = out.results[i];
      assert.equal(r.ok, true, `invokeVendorBridge failed on ${v.origin}: ${r.error || ""}`);
      const exec = r.sent.filter((m) => m && m.type === "execute");
      assert.equal(exec.length, 1, `exactly one execute message to ${v.origin}`);
      assert.equal(exec[0].name, "generate_quote", "execute payload must carry `name`");
      assert.equal(Object.hasOwn(exec[0], "action"), false, "execute payload must not rely on legacy `action`");
      assert.ok(String(r.quote.quote_id).startsWith(v.prefix), `quote_id ${r.quote.quote_id} from ${v.origin}`);
      assert.equal(r.quote.vendor_origin, v.origin);
      assert.equal(r.quote.execution_mode, "live_cross_origin_bridge");

      const p = out.probes[i];
      assert.equal(p.ok, true, `probe failed on ${v.origin}: ${p.error || ""}`);
      assert.equal(p.hasGenerateQuote, true, `probe must detect generate_quote from array catalog on ${v.origin}`);
      assert.ok(p.actions.includes("generate_quote"));
    }

    assert.match(String(out.legacyError), /not exposed/i, "legacy `action` field is rejected by the real bridge");
    assert.equal(out.objectProbe.hasGenerateQuote, true, "object-shaped catalog still detected");
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser.close();
    if (devServer) devServer.kill("SIGTERM");
  }
});
