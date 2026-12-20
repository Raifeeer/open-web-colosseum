import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { proxyChatCompletions } from "../api/v1/chat/completions.js";
import { handleSessionRequest } from "../api/v1/session.js";
import { MODELS_PAYLOAD } from "../api/v1/models.js";
import { MAX_PAYLOAD_BYTES, SESSION_HEADER, evaluateOrigin, extractClientIp } from "../api/v1/_proxy-security.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const SITES = [
  { name: "arena", port: 4100, dir: path.join(ROOT, "sites", "arena") },
  { name: "apex-supply", port: 4101, dir: path.join(ROOT, "sites", "apex-supply") },
  { name: "velvet-broker", port: 4102, dir: path.join(ROOT, "sites", "velvet-broker") },
  { name: "ironclad-vault", port: 4103, dir: path.join(ROOT, "sites", "ironclad-vault") },
];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com 'unsafe-inline'",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: https:",
  "connect-src 'self' https: http://127.0.0.1:* http://localhost:*",
  "frame-src 'self' https: http://127.0.0.1:* http://localhost:*",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

const BRIDGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' https: http://127.0.0.1:* http://localhost:*",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors https: http://127.0.0.1:* http://localhost:*",
  "form-action 'self'",
].join("; ");

function readBodyLimited(req, limitBytes = MAX_PAYLOAD_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    req.on("data", (c) => {
      total += c.length;
      if (total > limitBytes) {
        tooLarge = true;
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (tooLarge) {
        resolve({ tooLarge: true, byteLength: total, text: "" });
      } else {
        resolve({ tooLarge: false, byteLength: total, text: Buffer.concat(chunks).toString("utf8") });
      }
    });
    req.on("error", reject);
  });
}

function createSiteServer(site) {
  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${site.port}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    // Hardened API endpoints: strict Origin allowlist (NO wildcard CORS)
    if (pathname === "/api/v1/models" || pathname === "/api/v1/session" || pathname === "/api/v1/chat/completions") {
      const originHeader = req.headers.origin || "";
      const requireOrigin = pathname !== "/api/v1/models";
      const originResult = evaluateOrigin(originHeader, { requireOrigin });
      const corsHeaders = { Vary: "Origin" };
      if (originResult.allowOriginHeader) {
        corsHeaders["Access-Control-Allow-Origin"] = originResult.allowOriginHeader;
        corsHeaders["Access-Control-Allow-Methods"] = pathname.endsWith("/models") ? "GET, OPTIONS" : "POST, OPTIONS";
        corsHeaders["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-OWC-Session";
      }

      if (!originResult.allowed) {
        const message = originResult.reason === "missing_origin"
          ? "Origin header is required."
          : "Origin not allowed on hosted demo proxy.";
        res.writeHead(403, { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: { message, type: "origin_forbidden" } }));
        return;
      }

      if (req.method === "OPTIONS") {
        res.writeHead(204, corsHeaders);
        res.end();
        return;
      }

      if (pathname === "/api/v1/session") {
        const sessRes = await handleSessionRequest({
          method: req.method,
          headers: req.headers || {},
          remoteAddress: req.socket?.remoteAddress || "local",
        });
        res.writeHead(sessRes.status, {
          ...corsHeaders,
          "Cache-Control": "no-store",
          "Content-Type": "application/json; charset=utf-8",
        });
        res.end(sessRes.body ? JSON.stringify(sessRes.body) : "");
        return;
      }

      if (pathname === "/api/v1/models") {
        if (req.method !== "GET") {
          res.writeHead(405, { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ error: { message: "Method not allowed", type: "method_not_allowed" } }));
          return;
        }
        res.writeHead(200, { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(MODELS_PAYLOAD));
        return;
      }

      if (req.method !== "POST") {
        res.writeHead(405, { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: { message: "Method not allowed", type: "method_not_allowed" } }));
        return;
      }

      try {
        const { tooLarge, byteLength, text } = await readBodyLimited(req);
        if (tooLarge) {
          res.writeHead(413, { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ error: { message: `Request payload exceeds ${MAX_PAYLOAD_BYTES} byte limit.`, type: "payload_too_large" } }));
          return;
        }
        const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
        const sessionToken = String(req.headers?.[SESSION_HEADER] || "");
        const result = await proxyChatCompletions(text, {
          clientIp,
          origin: originHeader,
          sessionToken,
          rawByteLength: byteLength,
        });
        const respHeaders = { ...corsHeaders, "Content-Type": result.contentType || "application/json; charset=utf-8" };
        if (result.stream) {
          respHeaders["Cache-Control"] = "no-cache";
          res.writeHead(result.status, respHeaders);
          try {
            for await (const chunk of result.stream) {
              res.write(chunk);
            }
          } catch {} finally {
            result.clearTimer?.();
            res.end();
          }
          return;
        }
        res.writeHead(result.status, respHeaders);
        res.end(result.body);
      } catch {
        res.writeHead(502, { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: { message: "Upstream model gateway error", type: "upstream_error" } }));
      }
      return;
    }

    // Static file serving for this origin (CORS * for public agentic web manifests/networks/bridge)
    const isBridge = pathname.startsWith("/bridge/");
    const baseHeaders = {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    if (req.method === "OPTIONS") {
      res.writeHead(204, baseHeaders);
      res.end();
      return;
    }

    let relPath = pathname === "/" ? "/index.html" : pathname;
    if (relPath.endsWith("/")) relPath += "index.html";
    const resolved = path.resolve(site.dir, "." + relPath);
    if (!resolved.startsWith(site.dir)) {
      res.writeHead(403, { ...baseHeaders, "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    try {
      const stat = await fs.stat(resolved);
      const target = stat.isDirectory() ? path.join(resolved, "index.html") : resolved;
      const data = await fs.readFile(target);
      const ext = path.extname(target).toLowerCase();
      const headers = {
        ...baseHeaders,
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      };
      if (ext === ".html") {
        headers["Content-Security-Policy"] = isBridge ? BRIDGE_CSP : PAGE_CSP;
        if (!isBridge) {
          headers["X-Frame-Options"] = "DENY";
        }
      }
      res.writeHead(200, headers);
      res.end(data);
    } catch {
      res.writeHead(404, { ...baseHeaders, "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
    }
  });
}

const servers = SITES.map((site) => {
  const srv = createSiteServer(site);
  srv.listen(site.port, "127.0.0.1", () => {
    console.log(`[Open Web Colosseum] ${site.name.padEnd(16)} -> http://127.0.0.1:${site.port}`);
  });
  return srv;
});

function shutdown() {
  for (const s of servers) s.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
