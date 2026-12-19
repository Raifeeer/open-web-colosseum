// byok.js - memory-only BYOK profile storage.
//
// Security hardening: API keys are kept strictly in module-scoped memory for this
// tab only and are NEVER written to localStorage, sessionStorage, or cookies.
// On module load, any legacy persisted keys from earlier versions are purged.

import { normalizeModelName } from "./model.js";

const LEGACY_STORE_KEY = "nsweb-byok-profiles-v1";
const LEGACY_COOKIE_NAME = "nsweb_byok_profiles_v1";
const LEGACY_SESSION_KEYS = [
  "nsweb-byok-tab-key",
  "nsweb-byok-key",
  "nsweb-byok-router",
  "nsweb-byok-model",
];
const VERSION = 1;
const MAX_PROFILES = 12;

const emptyStore = () => ({ version: VERSION, selectedId: "", updatedAt: "", profiles: [] });

// Module-scoped in-memory state (never persisted to browser storage)
let memoryStore = emptyStore();
let memoryTabSetup = null;

export function purgeLegacyPersistedByokKeys() {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(LEGACY_STORE_KEY);
    }
  } catch {}
  try {
    if (typeof sessionStorage !== "undefined") {
      for (const name of LEGACY_SESSION_KEYS) {
        sessionStorage.removeItem(name);
      }
    }
  } catch {}
  try {
    if (typeof document !== "undefined") {
      document.cookie = `${LEGACY_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`;
    }
  } catch {}
}

purgeLegacyPersistedByokKeys();

export function loadByokStore() {
  return cloneStore(memoryStore);
}

export function getSelectedByokProfile(store = loadByokStore()) {
  if (!store.selectedId) return null;
  return store.profiles.find((p) => p.id === store.selectedId) || null;
}

export function upsertByokProfile(profile, { select = true } = {}) {
  const store = loadByokStore();
  const now = new Date().toISOString();
  const id = profile.id || newProfileId();
  const existing = store.profiles.find((p) => p.id === id) || {};
  const next = normalizeProfile({ ...existing, ...profile, id, updatedAt: now });
  if (!next) return { store, profile: null };

  const profiles = [next, ...store.profiles.filter((p) => p.id !== id)]
    .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
    .slice(0, MAX_PROFILES);
  const nextStore = {
    version: VERSION,
    selectedId: select ? id : store.selectedId,
    updatedAt: now,
    profiles,
  };
  saveByokStore(nextStore);
  return { store: cloneStore(memoryStore), profile: { ...next } };
}

export function deleteByokProfile(id) {
  const store = loadByokStore();
  const profiles = store.profiles.filter((p) => p.id !== id);
  const nextStore = {
    version: VERSION,
    selectedId: store.selectedId === id ? (profiles[0]?.id || "") : store.selectedId,
    updatedAt: new Date().toISOString(),
    profiles,
  };
  saveByokStore(nextStore);
  return cloneStore(memoryStore);
}

export function selectByokProfile(id) {
  const store = loadByokStore();
  const selectedId = store.profiles.some((p) => p.id === id) ? id : "";
  const nextStore = { ...store, selectedId, updatedAt: new Date().toISOString() };
  saveByokStore(nextStore);
  return cloneStore(memoryStore);
}

export function guessByokProfileName({ router, model } = {}) {
  const hay = `${router || ""} ${model || ""}`.toLowerCase();
  if (/localhost|127\.0\.0\.1|\[::1\]|:11434|:12434|ollama|docker/.test(hay)) return "Local LLM";
  if (/anthropic|claude/.test(hay)) return "Anthropic";
  if (/openrouter/.test(hay)) return "OpenRouter";
  if (/openai|gpt-/.test(hay)) return "OpenAI";
  return model || "LLM setup";
}

export function resolveByokRouter(router) {
  const value = String(router || "").trim();
  if (!value) return "";
  if (value.startsWith("/") && typeof location !== "undefined") {
    try { return new URL(value, location.origin).toString().replace(/\/$/, ""); } catch {}
  }
  return value;
}

export function portableByokRouter(router) {
  const value = String(router || "").trim();
  if (!value || typeof location === "undefined") return value;
  try {
    const url = new URL(value, location.origin);
    const path = url.pathname.replace(/\/$/, "");
    if (url.origin === location.origin && path === "/byok/v1") {
      return "/byok/v1";
    }
  } catch {}
  return value;
}

export function canUseByokCookie() {
  return false;
}

export function saveTabByokSetup(setup) {
  if (!setup) {
    memoryTabSetup = null;
    return;
  }
  memoryTabSetup = {
    key: String(setup.key || ""),
    router: String(setup.router || ""),
    model: String(setup.model || ""),
  };
}

export function loadTabByokSetup(savedProfile = getSelectedByokProfile()) {
  if (memoryTabSetup !== null) {
    return {
      key: memoryTabSetup.key,
      router: resolveByokRouter(memoryTabSetup.router),
      model: memoryTabSetup.model,
    };
  }
  return {
    key: savedProfile?.key || "",
    router: resolveByokRouter(savedProfile?.router || ""),
    model: savedProfile?.model || "",
  };
}

function saveByokStore(store) {
  memoryStore = normalizeStore(store) || emptyStore();
}

function cloneStore(store) {
  return {
    version: store.version,
    selectedId: store.selectedId,
    updatedAt: store.updatedAt,
    profiles: store.profiles.map((p) => ({ ...p })),
  };
}

function normalizeStore(raw) {
  if (!raw || typeof raw !== "object") return null;
  const profiles = (Array.isArray(raw.profiles) ? raw.profiles : [])
    .map(normalizeProfile)
    .filter(Boolean)
    .slice(0, MAX_PROFILES);
  const selectedId = profiles.some((p) => p.id === raw.selectedId) ? String(raw.selectedId) : "";
  return {
    version: VERSION,
    selectedId,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
    profiles,
  };
}

function normalizeProfile(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").trim() || newProfileId();
  const key = String(raw.key || "");
  const model = normalizeModelName(raw.model);
  const router = String(raw.router || "").trim();
  const runner = !!raw.runner;
  const name = String(raw.name || guessByokProfileName({ router, model })).trim().slice(0, 80);
  if (!key && !model && !router) return null;
  return {
    id,
    name: name || "LLM setup",
    key,
    model,
    router,
    runner,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
  };
}

function newProfileId() {
  try { if (crypto?.randomUUID) return crypto.randomUUID(); } catch {}
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
