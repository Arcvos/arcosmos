#!/usr/bin/env node
// Checks the API's values for well-known objects against published ones: which object a name
// finds, its type and place, its distance, radius, temperature and orbit, and that each
// derived value follows from its inputs.
//
//   ARCOSMOS_API_KEY=<key> pnpm check:data                                   # local
//   ARCOSMOS_API_KEY=<key> pnpm check:data --base https://api.arcosmos.space
//   pnpm check:data --help
//
// What's expected is in check-data/expected.json, each value with its tolerance and the
// source it was read in. AGENTS.md (Checking the data) has the rules for adding one.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { checkDerived, checkExpected, checkIdentity, checkValue } from "./check-data/compare.mjs";

const HELP = `Usage: ARCOSMOS_API_KEY=<key> node scripts/check-data.mjs [options]

  --base URL       The API to ask (default http://localhost:8787).
  --only TEXT      Only the objects whose name contains TEXT, in any case.
  --failures       Print only what fails or is open, not every value.
  --timeout MS     Give up on a request after this (default 60000).

Each value prints as ok, FAIL or open. "open" is a known disagreement waiting for a
decision, marked in expected.json: it doesn't fail the run, but one that now agrees does,
so its mark gets removed.

It makes about 145 requests, which a customer's key counts toward its quota (batches of
names count one per ten).

Exits 1 when anything fails, 2 when it couldn't run.`;

const { values: opts } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    base: { type: "string", default: "http://localhost:8787" },
    only: { type: "string" },
    failures: { type: "boolean", default: false },
    timeout: { type: "string", default: "60000" },
    help: { type: "boolean", default: false },
  },
});
if (opts.help) {
  console.log(HELP);
  process.exit(0);
}

const CONCURRENCY = 6;
const BATCH = 100;

function fail(message) {
  console.error(message);
  process.exit(2);
}

const key = process.env.ARCOSMOS_API_KEY;
if (!key) fail("Set ARCOSMOS_API_KEY to an API key.");
const api = `${opts.base.replace(/\/+$/, "")}/api/v1`;

const expected = JSON.parse(
  readFileSync(new URL("./check-data/expected.json", import.meta.url), "utf8"),
);
const mistakes = checkExpected(expected);
if (mistakes.length) fail(`expected.json:\n  ${mistakes.join("\n  ")}`);
const objects = expected.objects.filter(
  (o) => !opts.only || o.ask.toLowerCase().includes(opts.only.toLowerCase()),
);
if (objects.length === 0) fail(`No object's name contains "${opts.only}".`);

/** An answer's body. Waits out a rate limit, and stops the run when the API can't be asked. */
async function ask(path, body) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(`${api}${path}`, {
        method: body ? "POST" : "GET",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(Number(opts.timeout)),
      });
      const answer = await res.json();
      if (res.ok) return answer;
      const wait = Number(res.headers.get("retry-after"));
      if (res.status === 429 && wait > 0 && wait <= 60 && attempt < 5) {
        await new Promise((done) => setTimeout(done, wait * 1000));
        continue;
      }
      if (res.status >= 500 && attempt < 2) continue;
      fail(`${path}: ${res.status} ${answer.error?.message ?? ""}`);
    } catch (error) {
      if (attempt < 2) continue;
      fail(`${path}: ${error.message}. Is the API running at ${opts.base}?`);
    }
  }
}

const started = Date.now();

// Every spelling is resolved first, so each object is then asked for once, by its id.
const names = [...new Set(objects.flatMap((o) => [o.ask, ...(o.also ?? [])]))];
const found = new Map();
for (let i = 0; i < names.length; i += BATCH) {
  const { data } = await ask("/objects/resolve", { identifiers: names.slice(i, i + BATCH) });
  data.forEach((entry, n) => found.set(names[i + n], entry));
}
const idOf = (name) => {
  const entry = found.get(name);
  return entry.status === "resolved" ? entry.object.id : null;
};

const answers = new Map();
const queue = [...new Set(objects.map((o) => idOf(o.ask)).filter(Boolean))];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let id = queue.shift(); id; id = queue.shift())
      answers.set(id, (await ask(`/objects/${id}`)).data);
  }),
);

const count = { ok: 0, FAIL: 0, open: 0 };
/** One line's verdict. `open` names the decision a known disagreement waits for. */
function verdict(ok, open, text) {
  const mark = open ? (ok ? "FAIL" : "open") : ok ? "ok" : "FAIL";
  count[mark]++;
  if (opts.failures && mark === "ok") return [];
  const why = open ? (ok ? ` (agrees now: remove its "open")` : ` (open: ${open})`) : "";
  return [`  ${mark.padEnd(4)} ${text}${why}`];
}

for (const o of objects) {
  const lines = [];
  const id = idOf(o.ask);
  if (!id) {
    lines.push(...verdict(false, o.open, `names no single object: ${found.get(o.ask).status}`));
  } else {
    const object = answers.get(id);
    const wrong = checkIdentity(object, o);
    for (const name of o.also ?? [])
      if (idOf(name) !== id) wrong.push(`isn't what "${name}" finds`);
    lines.push(
      ...verdict(
        wrong.length === 0,
        o.open,
        `${object.canonical_name}, ${object.object_type}${wrong.length ? `: ${wrong.join("; ")}` : ""}`,
      ),
    );
    for (const v of o.values) {
      const { ok, got, why } = checkValue(object, v);
      const from = v.from === "derived" ? "" : ` (${v.from})`;
      const want = `${v.value}${v.tolerance ? ` ± ${v.tolerance}` : ""} ${v.unit}`;
      const text = `${v.quantity}${from} ${got ?? "none"}, expected ${want}`;
      const source = `, ${expected.sources[v.source].cite}${v.note ? `; ${v.note}` : ""}`;
      lines.push(...verdict(ok, v.open, ok ? text : `${text}${source}: ${why}`));
    }
    for (const d of object.derived) {
      const wrong = checkDerived(object, d);
      lines.push(
        ...verdict(
          wrong.length === 0,
          undefined,
          `derived ${d.quantity} ${wrong.length ? wrong.join("; ") : "follows from its inputs"}`,
        ),
      );
    }
  }
  if (lines.length) console.log(`${o.ask}\n${lines.join("\n")}`);
}

const seconds = ((Date.now() - started) / 1000).toFixed(0);
console.log(
  `\n${objects.length} objects, ${names.length} names: ${count.ok} agree, ${count.FAIL} fail, ${count.open} open, in ${seconds} s`,
);
process.exitCode = count.FAIL ? 1 : 0;
