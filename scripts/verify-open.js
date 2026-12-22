#!/usr/bin/env node
/**
 * IndoorStep Open — Automated Conformance, Continuity Server & Leak-Guard Verification
 * Usage: node scripts/verify-open.js
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

const FORBIDDEN_PATTERNS = [
  /\.env(\.|$)/i,
  /config\.local\.js$/i,
  /ai-plaque-planner/i,
  /pack-ai-editor/i,
  /multi-wing-stitcher/i,
  /floorplan-search/i,
  /headless-map-crawler/i,
  /interactive-map-extractor/i,
  /store-directory-scraper/i,
  /svg-floorplan-parser/i,
  /pdf-rasterizer/i,
  /openrouter-router/i,
  /places-enrichment/i,
  /venue-portal/i,
  /venue-onboarding/i,
  /venue-benchmark/i,
  /venue-claims/i,
  /venue-ops-store/i,
  /venue-research/i,
  /venue-seo/i,
  /outreach-optout/i,
  /admin-ops/i,
  /admin-jobs/i,
  /shortlinks\.js$/i,
  /firestore-store/i,
  /turnstile\.js$/i,
  /pack-registry\.js$/i,
  /admin\.html$/i,
  /venue-admin\.html$/i,
  /ai-planner\.html$/i,
  /shortlink\.html$/i,
  /pricing\.html$/i,
  /floorplan-vectorizer\.js$/i,
  /graph-editor\.js$/i,
  /INDOORSTEP_STATUS_REPORT/i,
  /company-docs/i,
  /AI_PLAQUE_PLANNER_SKILL/i
];

function walkFiles(dir, relBase = "") {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === ".git" || ent.name === "node_modules") continue;
    const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full, rel));
    else out.push(rel);
  }
  return out;
}

function checkNoPrivateLeaks() {
  const files = walkFiles(ROOT);
  const leaks = [];
  for (const rel of files) {
    for (const rx of FORBIDDEN_PATTERNS) {
      if (rx.test(rel)) leaks.push(`${rel} (matched ${rx})`);
    }
  }
  assert.strictEqual(leaks.length, 0, "Private/commercial files leaked into indoorstep-open:\n" + leaks.join("\n"));
  console.log(`✔ Leak guard PASS (${files.length} exported files scanned, 0 private SaaS files or secrets)`);
}

function checkLicensesAndDocs() {
  for (const f of ["LICENSE", "LICENSE-SPEC-CC0", "LICENSE-VIEWER-AGPL3", "NOTICE", "README.md", "RECOVERY.md", "Dockerfile", "docker-compose.yml", "server/open-server.js"]) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `Missing required Open Core file: ${f}`);
  }
  const agpl = fs.readFileSync(path.join(ROOT, "LICENSE-VIEWER-AGPL3"), "utf8");
  assert.ok(agpl.includes("GNU AFFERO GENERAL PUBLIC LICENSE"), "LICENSE-VIEWER-AGPL3 must contain GNU AGPL-3.0 text");
  console.log("✔ License & continuity files PASS (Apache-2.0 + CC0-1.0 + AGPL-3.0 + RECOVERY.md)");
}

function checkFilesAreComplete() {
  const [want, name] = fs.readFileSync(path.join(ROOT, "spec", "registry-v1.0.sha256"), "utf8").trim().split(/\s+/);
  const got = crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, "spec", name))).digest("hex");
  assert.strictEqual(got, want, `spec/${name} does not match its published SHA-256`);

  const viewer = path.join(ROOT, "viewer");
  const html = fs.readFileSync(path.join(viewer, "app.html"), "utf8");
  const sw = fs.readFileSync(path.join(viewer, "sw.js"), "utf8");
  const refs = Array.from(html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="(\.\/[^"?#]+)/g)).map(m => m[1])
    .concat(Array.from(sw.matchAll(/"(\.\/[^"?#]+\.[a-z0-9]+)"/gi)).map(m => m[1]).filter(r => !r.endsWith(".html"))); // it also names pages of the main website
  const missing = Array.from(new Set(refs)).filter(r => !fs.existsSync(path.join(viewer, r)));
  assert.deepStrictEqual(missing, [], "The viewer refers to files that are not in this repository");
  console.log("✔ Registry checksum and viewer files PASS");
}

function runSdkTests() {
  execFileSync(process.execPath, [path.join(ROOT, "packages", "js", "test.js")], { stdio: "pipe" });
  console.log("✔ JavaScript SDK conformance tests PASS");

  try {
    execFileSync("python3", ["-m", "unittest", "discover", "-s", path.join(ROOT, "packages", "python", "tests")], {
      cwd: ROOT,
      env: Object.assign({}, process.env, { PYTHONPATH: path.join(ROOT, "packages", "python"), PYTHONDONTWRITEBYTECODE: "1" }),
      stdio: "pipe"
    });
    console.log("✔ Python SDK conformance tests PASS");
  } catch (e) {
    if (e.code === "ENOENT") console.log("⚠ python3 not installed — skipping Python SDK test");
    else throw new Error("Python SDK tests failed: " + (e.stderr ? e.stderr.toString() : e.message));
  }

  try {
    execFileSync("go", ["test", "./..."], { cwd: path.join(ROOT, "packages", "go"), stdio: "pipe" });
    console.log("✔ Go SDK conformance tests PASS");
  } catch (e) {
    if (e.code === "ENOENT") console.log("⚠ go not installed — skipping Go SDK test");
    else throw new Error("Go SDK tests failed: " + (e.stderr ? e.stderr.toString() : e.message));
  }
}

async function testContinuityServer() {
  const { server } = require(path.join(ROOT, "server", "open-server.js"));
  const SAMPLE_ID = "bluewater-shopping-centre-kent-public";
  const tempStatusPath = path.join(ROOT, "packs", `${SAMPLE_ID}.status.json`);
  const hadStatus = fs.existsSync(tempStatusPath);
  const origStatus = hadStatus ? fs.readFileSync(tempStatusPath, "utf8") : null;

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Health
    const rHealth = await fetch(`${base}/v1/health`);
    assert.strictEqual(rHealth.status, 200);
    const jHealth = await rHealth.json();
    assert.strictEqual(jHealth.ok, true);
    assert.strictEqual(jHealth.edition, "indoorstep-open");
    assert.ok(jHealth.packsLoaded >= 1, "At least 1 sample pack must be loaded");

    // 2. Config
    const rCfg = await fetch(`${base}/v1/config`);
    assert.strictEqual(rCfg.status, 200);
    const jCfg = await rCfg.json();
    assert.strictEqual(jCfg.selfHosted, true);

    // 3. Offline Encode + Decode + Validate
    const rEnc = await fetch(`${base}/v1/encode?lat=51.5007&lon=-0.1246&floor=U2`);
    assert.strictEqual(rEnc.status, 200);
    const jEnc = await rEnc.json();
    assert.ok(jEnc.ok && jEnc.result && jEnc.result.code && jEnc.result.code.includes("-U2"));
    assert.ok(jEnc.result.code.startsWith("GBLON-"), "City pack must be loaded so London encodes as GBLON-*");

    const rDec = await fetch(`${base}/v1/decode?code=${encodeURIComponent(jEnc.result.code)}`);
    assert.strictEqual(rDec.status, 200);
    const jDec = await rDec.json();
    assert.ok(jDec.ok && jDec.result && Math.abs(jDec.result.lat - 51.5007) < 0.001);

    // 4. Local Packs Registry + Manifest + Live Outage Status Override
    const rPacks = await fetch(`${base}/v1/packs`);
    assert.strictEqual(rPacks.status, 200);
    const jPacks = await rPacks.json();
    assert.ok(jPacks.ok && jPacks.packs.some(p => p.id === SAMPLE_ID));

    const rPk = await fetch(`${base}/v1/packs/${SAMPLE_ID}`);
    assert.strictEqual(rPk.status, 200);
    const jPk = await rPk.json();
    assert.strictEqual(jPk.id, SAMPLE_ID);

    const rManifest = await fetch(`${base}/v1/packs/${SAMPLE_ID}?manifest=1`);
    assert.strictEqual(rManifest.status, 200);

    fs.writeFileSync(tempStatusPath, JSON.stringify({
      lifts: ["Atrium Lift 1"],
      emergencyMode: "advisory",
      emergencyMessage: "Continuity drill outage test",
      note: "Use West Wing Lift 2"
    }));
    const rStatus = await fetch(`${base}/v1/packs/${SAMPLE_ID}/status`);
    assert.strictEqual(rStatus.status, 200);
    assert.ok(String(rStatus.headers.get("cache-control") || "").includes("no-store"));
    const jStatus = await rStatus.json();
    assert.strictEqual(jStatus.emergencyMode, "advisory");
    assert.deepStrictEqual(jStatus.outages.lifts, ["Atrium Lift 1"]);

    // 5. Viewer App + Zero-Redirect QR Deep-Link + Static Assets + Traversal Guard
    const rApp = await fetch(`${base}/app`);
    assert.strictEqual(rApp.status, 200);
    const appHtml = await rApp.text();
    assert.ok(appHtml.includes("IndoorStep"), "Viewer HTML must render");

    const rPin = await fetch(`${base}/${encodeURIComponent(jEnc.result.code)}`);
    assert.strictEqual(rPin.status, 200);

    const rTrav = await fetch(`${base}/../server/open-server.js`);
    assert.ok(rTrav.status === 403 || rTrav.status === 404, "Path traversal must be blocked");

    const rBad = await fetch(`${base}/%E0%A4%A`);
    assert.strictEqual(rBad.status, 400, "A malformed address must be refused without stopping the server");
    assert.strictEqual((await fetch(`${base}/v1/health`)).status, 200);

    // 6. Write methods rejected on read-only open server
    const rPost = await fetch(`${base}/v1/packs`, { method: "POST" });
    assert.strictEqual(rPost.status, 405);

    console.log("✔ Continuity server end-to-end tests PASS (encode/decode, local packs, live outage override, QR deep-links, security guards)");
  } finally {
    if (hadStatus && origStatus !== null) fs.writeFileSync(tempStatusPath, origStatus);
    else if (fs.existsSync(tempStatusPath)) fs.unlinkSync(tempStatusPath);
    await new Promise((resolve) => server.close(resolve));
  }
}

(async () => {
  checkLicensesAndDocs();
  checkNoPrivateLeaks();
  checkFilesAreComplete();
  runSdkTests();
  await testContinuityServer();
  console.log("\nALL INDOORSTEP-OPEN VERIFICATION CHECKS PASSED ✔");
})().catch((err) => {
  console.error("\nVERIFICATION FAILED:", err && err.stack ? err.stack : err);
  process.exit(1);
});
