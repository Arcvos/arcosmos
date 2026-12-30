#!/usr/bin/env node
// Checks that the API in this checkout breaks no client of the released one: v1's policy
// (VERSIONING in api/src/v1/index.ts) allows only additions.
//
//   pnpm check:contract            # needs no server, database, key or network
//   pnpm check:contract --update   # record what production serves; a deploy of the API runs it
//   pnpm check:contract --help
//
// It builds the OpenAPI document from api/src and compares it with check-contract/released.json,
// the document production served when that file was last updated. The rules are in
// check-contract/compare.mjs. A break the owner has approved is listed in
// check-contract/approved.json. AGENTS.md (The contract check) says how to use both.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { apiDocument } from "../packages/sdk/scripts/api-document.ts";
import { breaks, judge, released } from "./check-contract/compare.mjs";

const PRODUCTION = "https://api.arcosmos.space/api/v1/openapi.json";
const HELP = `Usage: pnpm check:contract [options]

  --update         Replace released.json with the document production serves, after a
                   deploy of the API. Refused when that document breaks the one recorded
                   and approved.json doesn't allow it. Approvals it releases are removed.
  --from SOURCE    With --update, a URL or file to read instead of production's
                   (${PRODUCTION}).

Exits 1 when a break isn't approved, or an approval matches nothing.`;

const file = (name) => new URL(`check-contract/${name}`, import.meta.url);
const read = (at) => JSON.parse(readFileSync(at, "utf8"));
const write = (at, value) => writeFileSync(at, `${JSON.stringify(value, null, 1)}\n`);

const { values: opts } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    update: { type: "boolean", default: false },
    from: { type: "string", default: PRODUCTION },
    help: { type: "boolean", default: false },
  },
});

function print(found) {
  for (const { id, routes } of found) {
    console.log(`  ${id}`);
    if (routes.length && !id.startsWith(routes[0])) {
      const more = routes.length > 4 ? ` and ${routes.length - 4} more` : "";
      console.log(`    in ${routes.slice(0, 4).join(", ")}${more}`);
    }
  }
}

async function document(source) {
  if (!/^https?:/.test(source)) return read(source);
  const response = await fetch(source, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${source} answered ${response.status}`);
  return response.json();
}

async function check() {
  const { unapproved, allowed, stale } = judge(breaks(read(file("released.json")), await apiDocument()), read(file("approved.json")));
  if (allowed.length) {
    console.log("Approved breaks, not yet released:");
    print(allowed);
  }
  if (unapproved.length) {
    console.log("These would break clients of the released API:");
    print(unapproved);
    console.log(
      "\nv1 allows only additions. Keep the old form beside the new one, or leave it for v2."
      + "\nOnly the owner may approve a break: AGENTS.md, The contract check.",
    );
  }
  if (stale.length) {
    console.log("These approvals match no break. Remove them from approved.json:");
    for (const entry of stale) console.log(`  ${entry.break}`);
  }
  if (unapproved.length || stale.length) return 1;
  console.log("The API breaks no client of the released one.");
  return 0;
}

async function update() {
  const now = released(await document(opts.from));
  const approved = read(file("approved.json"));
  if (existsSync(file("released.json"))) {
    const { unapproved, allowed } = judge(breaks(read(file("released.json")), now), approved);
    if (unapproved.length) {
      console.log(`Not updated: ${opts.from} breaks the released document in ways nobody approved:`);
      print(unapproved);
      return 1;
    }
    if (allowed.length) {
      const done = new Set(allowed.map((b) => b.id));
      write(file("approved.json"), approved.filter((entry) => !done.has(entry.break)));
      console.log("Released, and removed from approved.json:");
      print(allowed);
    }
  }
  if (existsSync(file("released.json")) && isDeepStrictEqual(read(file("released.json")), now)) {
    console.log("released.json is up to date already.");
    return 0;
  }
  write(file("released.json"), now);
  console.log("released.json is updated. Commit it.");
  return 0;
}

if (opts.help) console.log(HELP);
else process.exitCode = await (opts.update ? update() : check());
