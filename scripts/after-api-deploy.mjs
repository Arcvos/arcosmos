#!/usr/bin/env node
// What follows a deploy of the API. `pnpm --filter api run deploy` runs it by itself (api's
// postdeploy), and it is safe to run again: `pnpm after:api-deploy`.
//
//   1. Waits until production serves this checkout's API.
//   2. Records that document as the released contract (check-contract/released.json), to commit
//      when it changed.
//   3. Publishes api/server.json to the MCP Registry, if the registry lacks its version.
//
// Publishing needs the two paths in api/.env.mcp, which git ignores: MCP_PUBLISHER, the
// mcp-publisher program, and MCP_PRIVATE_KEY_FILE, the key that proves arcosmos.space is ours.
// Without them a new version is only pointed out. AGENTS.md: The contract check, The MCP server.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseEnv } from "node:util";
import { apiDocument } from "../packages/sdk/scripts/api-document.ts";
import { released } from "./check-contract/compare.mjs";

const PRODUCTION = "https://api.arcosmos.space/api/v1/openapi.json";
const REGISTRY = "https://registry.modelcontextprotocol.io";
const DOMAIN = "arcosmos.space";
const WAIT_MS = 90_000;
const root = fileURLToPath(new URL("..", import.meta.url));
const api = fileURLToPath(new URL("../api", import.meta.url));

/** Whether production answers with this checkout's API before the wait is over. */
async function live() {
  const ours = JSON.parse(JSON.stringify(released(await apiDocument())));
  for (const until = Date.now() + WAIT_MS; ;) {
    try {
      const response = await fetch(`${PRODUCTION}?t=${Date.now()}`, { signal: AbortSignal.timeout(15_000) });
      if (response.ok && isDeepStrictEqual(released(await response.json()), ours)) return true;
    } catch {
      // Unreachable for a moment: asked again below.
    }
    if (Date.now() > until) return false;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}

function contract() {
  execFileSync(process.execPath, [
    "--experimental-transform-types", "--disable-warning=ExperimentalWarning", "scripts/check-contract.mjs", "--update",
  ], { cwd: root, stdio: "inherit" });
}

async function registry() {
  const { name, version } = JSON.parse(readFileSync(`${api}/server.json`, "utf8"));
  const response = await fetch(`${REGISTRY}/v0.1/servers/${encodeURIComponent(name)}/versions/${version}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (response.ok) return console.log(`MCP Registry: ${name} ${version} is listed already.`);
  if (response.status !== 404) throw new Error(`the MCP Registry answered ${response.status} about ${name} ${version}`);

  const settings = existsSync(`${api}/.env.mcp`) ? parseEnv(readFileSync(`${api}/.env.mcp`, "utf8")) : {};
  const { MCP_PUBLISHER: publisher, MCP_PRIVATE_KEY_FILE: key } = settings;
  if (!publisher || !key) {
    return console.warn(`MCP Registry: ${name} ${version} is new and NOT published: api/.env.mcp doesn't name the publisher and the key.`);
  }
  const run = (...args) => execFileSync(publisher, args, { cwd: api, stdio: "inherit" });
  run("validate");
  run("login", "dns", "--domain", DOMAIN, "--private-key-file", key);
  try {
    run("publish");
  } finally {
    run("logout");
  }
  console.log(`MCP Registry: published ${name} ${version}.`);
}

console.log("\nWaiting for production to serve this checkout's API...");
if (!(await live())) {
  console.error(`Production doesn't serve this checkout's API after ${WAIT_MS / 1000} s, so nothing more was done.`
    + "\nCheck the deploy, then run pnpm after:api-deploy.");
  process.exit(1);
}
let failed = false;
for (const step of [contract, registry]) {
  try {
    await step();
  } catch (error) {
    failed = true;
    console.error(`${step.name}: ${error.message}`);
  }
}
if (failed) {
  console.error("The API is deployed, but a step above failed. Fix it, then run pnpm after:api-deploy.");
  process.exitCode = 1;
}
