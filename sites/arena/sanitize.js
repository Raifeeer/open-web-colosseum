const HTML_ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

export function safeHttpUrl(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return parsed.toString();
  } catch {
    return "";
  }
}

export function safeAccentColor(value, fallback = "#1E6B4B") {
  const str = String(value ?? "").trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(str) ? str : fallback;
}

export function safeOriginHost(origin) {
  const safe = safeHttpUrl(origin);
  if (!safe) return "unknown-origin";
  try {
    return new URL(safe).host;
  } catch {
    return "unknown-origin";
  }
}
