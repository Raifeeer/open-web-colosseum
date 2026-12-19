import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { proxyChatCompletions } from "../api/v1/chat/completions.js";
import { MODELS_PAYLOAD } from "../api/v1/models.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const SITES = [
  { name: "Colosseum Arena", port: 4100, dir: path.join(ROOT, "sites/arena") },
  { name: "Apex Supply", port: 4101, dir: path.join(ROOT, "sites/apex-supply") },
  { name: "Velvet Broker", port: 4102, dir: path.join(ROOT, "sites/velvet-broker") },
  { name: "Ironclad Vault", port: 4103, dir: path.join(ROOT, "sites/ironclad-vault") },
];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".hocon": "text/plain; charset=utf-8",
};

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function createSiteServer(site) {
  return http.createServer(async (req, res) => {
    setCors(res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${site.port}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    // Publisher-funded OpenAI-compatible LLM proxy
    if (pathname === "/api/v1/models" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(MODELS_PAYLOAD));
      return;
    }

    if (pathname === "/api/v1/chat/completions" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = await proxyChatCompletions(body, req.socket?.remoteAddress || "127.0.0.1");
        if (result.body !== undefined) {
          res.writeHead(result.status, { "Content-Type": "application/json; charset=utf-8" });
          res.end(result.body);
          return;
        }
        const headers = { "Content-Type": result.contentType };
        if (result.contentType.includes("text/event-stream")) {
          headers["Cache-Control"] = "no-cache";
        }
        res.writeHead(result.status, headers);
        if (result.contentType.includes("text/event-stream") && result.upstream.body) {
          for await (const chunk of result.upstream.body) {
            res.write(chunk);
          }
          res.end();
          return;
        }
        const text = await result.upstream.text();
        res.end(text);
      } catch (err) {
        res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: { message: err?.message || "Proxy error" } }));
      }
      return;
    }

    // Static file serving for this origin
    let relPath = pathname === "/" ? "/index.html" : pathname;
    if (relPath.endsWith("/")) relPath += "index.html";
    const resolved = path.resolve(site.dir, "." + relPath);
    if (!resolved.startsWith(site.dir)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    try {
      const stat = await fs.stat(resolved);
      const target = stat.isDirectory() ? path.join(resolved, "index.html") : resolved;
      const data = await fs.readFile(target);
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(data);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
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
