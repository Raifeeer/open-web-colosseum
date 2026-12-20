#!/usr/bin/env node
// Builds clean, self-contained per-origin Vercel deployment directories under .deploy-stage/<site>
// Static site assets go under public/ (configured as outputDirectory) while api/v1 and package.json
// stay outside public/, so /sites, /tests, /server, /docs, /package.json all return genuine 404s.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const STAGE_ROOT = path.join(ROOT, ".deploy-stage");

export const SITES = [
  { key: "arena", project: "open-web-colosseum", sourceVercel: "vercel.json" },
  { key: "apex-supply", project: "owc-apex-supply", sourceVercel: "sites/apex-supply/vercel.json" },
  { key: "velvet-broker", project: "owc-velvet-broker", sourceVercel: "sites/velvet-broker/vercel.json" },
  { key: "ironclad-vault", project: "owc-ironclad-vault", sourceVercel: "sites/ironclad-vault/vercel.json" },
];

async function copyDir(src, dest, excludeNames = new Set()) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (excludeNames.has(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(s, d, excludeNames);
    } else if (entry.isFile()) {
      await fs.copyFile(s, d);
    }
  }
}

export async function stageAllSites({ outRoot = STAGE_ROOT } = {}) {
  const pkg = JSON.parse(await fs.readFile(path.join(ROOT, "package.json"), "utf8"));
  const runtimePkg = {
    name: "open-web-colosseum-runtime",
    private: true,
    type: "module",
    dependencies: pkg.dependencies || {},
  };

  await fs.rm(outRoot, { recursive: true, force: true });
  const staged = [];

  for (const site of SITES) {
    const dest = path.join(outRoot, site.key);
    const publicDir = path.join(dest, "public");
    const siteSrc = path.join(ROOT, "sites", site.key);

    await copyDir(siteSrc, publicDir, new Set(["vercel.json"]));
    await copyDir(path.join(ROOT, "api"), path.join(dest, "api"));

    const srcVercel = JSON.parse(await fs.readFile(path.join(ROOT, site.sourceVercel), "utf8"));
    const stagedVercel = {
      outputDirectory: "public",
      headers: srcVercel.headers || [],
    };

    await fs.writeFile(path.join(dest, "vercel.json"), JSON.stringify(stagedVercel, null, 2) + "\n");
    await fs.writeFile(path.join(dest, "package.json"), JSON.stringify(runtimePkg, null, 2) + "\n");

    staged.push({ ...site, dir: dest, publicDir });
  }

  return staged;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const staged = await stageAllSites();
  for (const s of staged) {
    console.log(`Staged ${s.key} (${s.project}) -> ${path.relative(ROOT, s.dir)} (public/ isolated)`);
  }
}
