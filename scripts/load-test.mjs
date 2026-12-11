#!/usr/bin/env node
// A stepped load test, to find where the API or the site stops keeping up: each step runs a
// number of concurrent clients, each sending requests back to back, for a fixed time, and
// reports throughput, latency and errors. It stops at the first step past the limits.
//
//   node scripts/load-test.mjs --target api --mix uncached        # the database's ceiling
//   node scripts/load-test.mjs --target api --mix cached          # the response cache's
//   node scripts/load-test.mjs --target api --mix mcp             # the same through MCP tools
//   node scripts/load-test.mjs --target site --mix spike          # a crowd on shared pages
//   node scripts/load-test.mjs --help
//
// Against production (--production), run it at a quiet time, never during an ingest, and
// watch PlanetScale's dashboard while it runs. AGENTS.md (Operations, Load testing) has the
// steps, including the first-party key it needs.
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const HELP = `Usage: node scripts/load-test.mjs [options]

  --target api|site     What to load (default api).
  --mix NAME            api: uncached (objects nobody asked for lately: the database's
                        ceiling), cached (the same few answers: the response cache's), or
                        mcp (requests like uncached's, as MCP tool calls to /mcp).
                        site: spike (a few shared pages: the page cache's).
  --base URL            Where to send requests. Defaults to the local dev servers:
                        http://localhost:8787 (api), http://localhost:3000 (site).
  --production          Required when --base is arcosmos.space or api.arcosmos.space.
  --steps LIST          Concurrent clients per step (default 1,2,4,8,16,32).
  --step-seconds N      How long each step runs (default 30).
  --max-p95 MS          Stop after a step whose p95 latency is above this (default 3000).
  --max-errors PCT      Stop after a step with more failures than this (default 2).
  --max-requests N      Never send more than this in all (default 30000).
  --timeout MS          Give up on a request after this (default 30000).
  --key-env NAME        The environment variable holding the API key (default
                        ARCOSMOS_LOAD_TEST_KEY). Needed for --target api.
  --out FILE            Also write every step's numbers to FILE as JSON.
  --dry-run             Print the plan and sample requests, and send nothing.

With a first-party key (pnpm ingest client-key load-test), each request names a made-up
visitor from 198.18.0.0/15, the range set aside for benchmarks, so the per-visitor limits
(RL_VISITOR, RL_UNCACHED) don't stop the test, just as they don't stop a crowd of real
visitors. Any other key is held to its plan's rate and quota. The MCP endpoint passes the
visitor on to the routes its tools call, so the mcp mix is limited the same way.

A tool call answers 200 even when its route refused it, so the mcp mix counts each call by
its route's status, which the tool's error carries (a 429 or 5xx is still a failure). Its
calls don't say whether the response cache answered, so hit% is blank for it.

The site can't be tested this way past one address's limits: the site's WAF rule and the
API's per-visitor limits count this machine as one visitor. Its pages that the page cache
holds (--mix spike) are what a crowd on a shared link asks for.`;

const { values: opts } = parseArgs({
  options: {
    target: { type: "string", default: "api" },
    mix: { type: "string" },
    base: { type: "string" },
    production: { type: "boolean", default: false },
    steps: { type: "string", default: "1,2,4,8,16,32" },
    "step-seconds": { type: "string", default: "30" },
    "max-p95": { type: "string", default: "3000" },
    "max-errors": { type: "string", default: "2" },
    "max-requests": { type: "string", default: "30000" },
    timeout: { type: "string", default: "30000" },
    "key-env": { type: "string", default: "ARCOSMOS_LOAD_TEST_KEY" },
    out: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (opts.help) {
  console.log(HELP);
  process.exit(0);
}

function fail(message) {
  console.error(`load-test: ${message}`);
  process.exit(2);
}

const number = (name) => {
  const n = Number(opts[name]);
  if (!Number.isFinite(n) || n <= 0) fail(`--${name} must be a positive number`);
  return n;
};

// --- What to send -------------------------------------------------------------------

const randomIn = (lo, hi) => lo + Math.random() * (hi - lo);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
/** A Hipparcos number: the new reduction's run to 120,404, with gaps that answer 404. */
const hip = () => `HIP ${1 + Math.floor(Math.random() * 120_404)}`;
const objectPath = (identifier, rest = "") => `/api/v1/objects/${encodeURIComponent(identifier)}${rest}`;
/** A random place on the sky, uniform over the sphere. */
const skyPoint = () => ({
  ra: randomIn(0, 360).toFixed(5),
  dec: ((Math.asin(randomIn(-1, 1)) * 180) / Math.PI).toFixed(5),
});

/** The MCP revision the mcp mix speaks, as api/test/mcp.ts does. */
const MCP_PROTOCOL = "2026-07-28";
const MCP_META = {
  "io.modelcontextprotocol/protocolVersion": MCP_PROTOCOL,
  "io.modelcontextprotocol/clientInfo": { name: "arcosmos-load-test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

/** A tool's call to /mcp: one JSON-RPC request, its method and tool named in headers too. */
const tool = (name, args) => ({
  method: "POST",
  path: "/mcp",
  label: `${name} ${JSON.stringify(args)}`.slice(0, 120),
  mcp: true,
  headers: {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": MCP_PROTOCOL,
    "mcp-method": "tools/call",
    "mcp-name": name,
  },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args, _meta: MCP_META } }),
});

/**
 * Each mix: weighted request makers. Each maker returns a path on the target's base, to
 * GET, or a request: `{ method, path, headers, body, label, mcp }`.
 */
const MIXES = {
  api: {
    // What a crowd of new visitors asks for: objects nobody has looked up lately, as the
    // lookup page asks for them, and searches around random places. Nearly every request
    // misses the response cache, so this measures the database.
    uncached: [
      [4, () => objectPath(hip())],
      [1, () => objectPath(hip(), "/classifications")],
      [1, () => objectPath(hip(), "/parents?limit=50")],
      [1, () => objectPath(hip(), "/members?limit=50")],
      [2, () => {
        const { ra, dec } = skyPoint();
        return `/api/v1/sky/cone?ra=${ra}&dec=${dec}&radius=${encodeURIComponent("30 arcsec")}`;
      }],
      [1, () => {
        const { ra, dec } = skyPoint();
        const distance = `${randomIn(5, 90).toFixed(2)} pc`;
        return `/api/v1/sky/nearby?ra=${ra}&dec=${dec}&distance=${encodeURIComponent(distance)}&radius=${encodeURIComponent("3 pc")}`;
      }],
    ],
    // The same few answers over and over, as a crowd on one page asks for them.
    cached: [
      [1, () => objectPath(pick(["Betelgeuse", "Sirius", "Vega", "Proxima Centauri", "TRAPPIST-1", "Andromeda Galaxy"]))],
      [1, () => objectPath(pick(["Betelgeuse", "TRAPPIST-1"]), "/classifications")],
      [1, () => `/api/v1/objects/${encodeURIComponent("Proxima Centauri")}/nearby?radius=${encodeURIComponent("10 ly")}`],
    ],
    // What assistants asking new questions cost: requests like uncached's, as MCP tool
    // calls. Each is one request to a route (resolve_names, one per 10 names), plus the
    // endpoint's own work: reading the JSON-RPC, a server built per call, the summary.
    mcp: [
      [4, () => tool("get_object", { identifier: hip() })],
      [1, () => tool("get_system", { identifier: hip() })],
      [1, () => tool("resolve_names", { names: Array.from({ length: 10 }, hip) })],
      [2, () => {
        const { ra, dec } = skyPoint();
        return tool("cone_search", { ra: Number(ra), dec: Number(dec), radius: "30 arcsec" });
      }],
      [1, () => {
        const { ra, dec } = skyPoint();
        return tool("stars_near", { ra: Number(ra), dec: Number(dec), distance: `${randomIn(5, 90).toFixed(2)} pc`, radius: "3 pc" });
      }],
    ],
  },
  site: {
    // A crowd on shared links: the pages the page cache keeps.
    spike: [
      [3, () => "/"],
      [2, () => "/stars/betelgeuse"],
      [2, () => "/compare/sun-vs-betelgeuse"],
      [1, () => "/apps/sizes"],
      [1, () => "/apps/neighborhood"],
      [1, () => "/nearest-stars"],
      [1, () => "/systems/trappist-1"],
    ],
  },
};

const target = opts.target;
if (!(target in MIXES)) fail(`--target must be ${Object.keys(MIXES).join(" or ")}`);
const mixName = opts.mix ?? Object.keys(MIXES[target])[0];
const mix = MIXES[target][mixName];
if (!mix) fail(`--mix for ${target} must be ${Object.keys(MIXES[target]).join(" or ")}`);
const totalWeight = mix.reduce((sum, [w]) => sum + w, 0);
/** The next request: a maker's, a bare path as a GET. */
function nextRequest() {
  let r = Math.random() * totalWeight;
  let made = mix[mix.length - 1][1];
  for (const [w, make] of mix) {
    if ((r -= w) < 0) {
      made = make;
      break;
    }
  }
  const next = made();
  return typeof next === "string" ? { method: "GET", path: next, label: next } : next;
}

const base = new URL(opts.base ?? (target === "api" ? "http://localhost:8787" : "http://localhost:3000"));
const PRODUCTION_HOSTS = new Set(["arcosmos.space", "api.arcosmos.space"]);
if (PRODUCTION_HOSTS.has(base.hostname) && !opts.production) {
  fail(`${base.origin} is production: add --production to load it.`);
}

const steps = opts.steps.split(",").map((s) => Number(s.trim()));
if (steps.some((n) => !Number.isInteger(n) || n <= 0)) fail("--steps must be positive whole numbers");
const stepMs = number("step-seconds") * 1000;
const maxP95 = number("max-p95");
const maxErrors = Number(opts["max-errors"]);
const maxRequests = number("max-requests");
const timeoutMs = number("timeout");

const headers = { "user-agent": "arcosmos-load-test" };
if (target === "api") {
  const key = process.env[opts["key-env"]];
  if (!key && !opts["dry-run"]) fail(`set ${opts["key-env"]} to the API key to test with (see --help)`);
  if (key) headers.authorization = `Bearer ${key}`;
  headers["x-arcosmos-app"] = "load-test";
}

/** A made-up visitor in 198.18.0.0/15 (RFC 2544, for benchmarks). */
const visitor = () => `198.${18 + Math.floor(Math.random() * 2)}.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`;

// --- Running a step ------------------------------------------------------------------

let sent = 0;

/**
 * The status a tool's call ended with, from its JSON-RPC answer: its route's when the tool
 * reports the route's error, 400 for arguments refused, else 200. Null when the answer
 * isn't one.
 */
function toolStatus(text) {
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (body?.error) return [-32700, -32600, -32601, -32602].includes(body.error.code) ? 400 : 500;
  const result = body?.result;
  if (!result) return null;
  if (!result.isError) return 200;
  try {
    return JSON.parse(result.content?.[0]?.text ?? "").error?.status ?? 400;
  } catch {
    return 400;
  }
}

/** One request: its latency, status (0 for none), and which cache answered it. */
async function request() {
  const { method, path, label, headers: own, body, mcp } = nextRequest();
  const started = performance.now();
  try {
    const res = await fetch(new URL(path, base), {
      method,
      headers: { ...headers, ...own, ...(target === "api" ? { "x-arcosmos-visitor": visitor() } : {}) },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    const cache = res.headers.get("x-cache") ?? res.headers.get("x-page-cache") ?? "";
    const status = mcp && res.status === 200 ? toolStatus(text) : res.status;
    if (status === null) return { ms: performance.now() - started, status: 0, cache, path: label, error: "not an MCP answer" };
    return { ms: performance.now() - started, status, cache, path: label };
  } catch (err) {
    return { ms: performance.now() - started, status: 0, cache: "", path: label, error: err.name === "TimeoutError" ? "timeout" : err.message };
  }
}

const percentile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : NaN);

async function runStep(concurrency) {
  const results = [];
  const deadline = performance.now() + stepMs;
  const started = performance.now();
  const worker = async () => {
    while (performance.now() < deadline && sent < maxRequests) {
      sent++;
      results.push(await request());
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  const seconds = (performance.now() - started) / 1000;
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  const count = (test) => results.filter(test).length;
  // A failure is what a visitor would see as one: no answer, a refusal or a server error.
  const failures = count((r) => r.status === 0 || r.status === 429 || r.status >= 500);
  const examples = [...new Set(results.filter((r) => r.status === 0 || r.status >= 429).map((r) => `${r.status || r.error} ${r.path}`))].slice(0, 3);
  return {
    concurrency,
    requests: results.length,
    perSecond: results.length / seconds,
    p50: percentile(ms, 50),
    p95: percentile(ms, 95),
    p99: percentile(ms, 99),
    max: ms.at(-1) ?? NaN,
    ok: count((r) => r.status > 0 && r.status < 400),
    clientErrors: count((r) => r.status >= 400 && r.status < 500 && r.status !== 429),
    rateLimited: count((r) => r.status === 429),
    serverErrors: count((r) => r.status >= 500),
    noAnswer: count((r) => r.status === 0),
    failurePct: results.length ? (100 * failures) / results.length : 0,
    misses: count((r) => r.cache === "MISS"),
    hits: count((r) => r.cache === "HIT"),
    examples,
  };
}

// --- The run -------------------------------------------------------------------------

const fmt = (n, digits = 0) => (Number.isFinite(n) ? n.toFixed(digits) : "-");
const pad = (s, n) => String(s).padStart(n);

console.log(`Load test: ${target} (${mixName}) at ${base.origin}`);
console.log(`Steps of ${steps.join(", ")} concurrent clients, ${stepMs / 1000} s each; stops past p95 ${maxP95} ms or ${maxErrors}% failures, or at ${maxRequests} requests.`);
if (opts["dry-run"]) {
  console.log("\nSample requests:");
  for (let i = 0; i < 8; i++) {
    const next = nextRequest();
    console.log(`  ${next.method} ${new URL(next.path, base)}${next.mcp ? `  ${next.label}` : ""}`);
  }
  process.exit(0);
}

console.log(`\n${pad("clients", 7)} ${pad("req/s", 7)} ${pad("p50", 6)} ${pad("p95", 6)} ${pad("p99", 6)} ${pad("max", 6)} ${pad("ok", 6)} ${pad("4xx", 5)} ${pad("429", 5)} ${pad("5xx", 5)} ${pad("none", 5)} ${pad("hit%", 5)}`);
const report = [];
let stopped = null;
for (const concurrency of steps) {
  if (sent >= maxRequests) {
    stopped = `reached ${maxRequests} requests`;
    break;
  }
  const step = await runStep(concurrency);
  report.push(step);
  const cached = step.hits + step.misses;
  console.log(
    `${pad(step.concurrency, 7)} ${pad(fmt(step.perSecond, 1), 7)} ${pad(fmt(step.p50), 6)} ${pad(fmt(step.p95), 6)} ${pad(fmt(step.p99), 6)} ${pad(fmt(step.max), 6)} ${pad(step.ok, 6)} ${pad(step.clientErrors, 5)} ${pad(step.rateLimited, 5)} ${pad(step.serverErrors, 5)} ${pad(step.noAnswer, 5)} ${pad(cached ? fmt((100 * step.hits) / cached) : "-", 5)}`,
  );
  for (const example of step.examples) console.log(`        e.g. ${example}`);
  if (step.p95 > maxP95) {
    stopped = `p95 ${fmt(step.p95)} ms at ${concurrency} clients`;
    break;
  }
  if (step.failurePct > maxErrors) {
    stopped = `${fmt(step.failurePct, 1)}% failures at ${concurrency} clients`;
    break;
  }
}

const good = report.filter((s) => s.p95 <= maxP95 && s.failurePct <= maxErrors);
const best = good.reduce((a, s) => (!a || s.perSecond > a.perSecond ? s : a), null);
console.log(stopped ? `\nStopped: ${stopped}.` : "\nEvery step ran.");
console.log(
  best
    ? `Most within limits: ${fmt(best.perSecond, 1)} requests/s at ${best.concurrency} clients (p95 ${fmt(best.p95)} ms).`
    : "No step stayed within the limits.",
);
console.log("Latency in ms, from this machine. hit% is the share the response or page cache answered.");
if (opts.out) {
  writeFileSync(opts.out, JSON.stringify({ target, mix: mixName, base: base.origin, stepSeconds: stepMs / 1000, stopped, steps: report }, null, 2));
  console.log(`Wrote ${opts.out}.`);
}
