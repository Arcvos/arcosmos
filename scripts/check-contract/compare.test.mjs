// The contract check's rules, each on a small document: every kind of break, and every kind
// of addition it must let through. Run with `node --test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { breaks, judge, released } from "./compare.mjs";

const string = { type: "string" };
const number = { type: "number" };
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const literal = (value) => ({ type: "string", enum: [value] });
const closed = (...values) => ({ type: "string", enum: values });
/** As openEnum() writes one. */
const open = (...values) => ({ anyOf: [closed(...values), { type: "string", description: "Another value" }] });
const orNull = (schema) => ({ anyOf: [schema, { type: "null" }] });
const object = (properties, required = Object.keys(properties)) => ({ type: "object", properties, required });
const json = (schema) => ({ content: { "application/json": { schema } } });
const error = (code) => object({ error: object({ code: literal(code), message: string }) });

/** A document with one route, GET /things, and whatever `change` makes of it. */
function doc(change = () => {}) {
  const document = {
    openapi: "3.1.0",
    info: { title: "Test", version: "1" },
    servers: [{ url: "/api/v1" }],
    security: [{ apiKey: [] }],
    components: {
      securitySchemes: { apiKey: { type: "http", scheme: "bearer", description: "A key" } },
      schemas: { Thing: object({ id: string }) },
    },
    paths: {
      "/things": {
        get: {
          operationId: "listThings",
          parameters: [],
          responses: { 200: { description: "Things", ...json(object({ data: { type: "array", items: ref("Thing") } })) } },
        },
      },
    },
  };
  change(document, document.paths["/things"].get);
  return document;
}

const ids = (before, after) => breaks(before, after).map((b) => b.id);

/** What changing a field of a response from one schema to another breaks. */
const inResponse = (before, after) => ids(
  doc((d) => { d.components.schemas.Thing = object({ x: before }); }),
  doc((d) => { d.components.schemas.Thing = object({ x: after }); }),
);
/** The same for a query parameter. */
const inQuery = (before, after) => {
  const at = (schema) => doc((_, op) => { op.parameters = [{ name: "x", in: "query", required: false, schema }]; });
  return ids(at(before), at(after));
};
/** The same for a request's body. */
const inBody = (before, after) => {
  const at = (schema) => doc((_, op) => { op.requestBody = { required: true, ...json(schema) }; });
  return ids(at(before), at(after));
};
const PARAMETER = "GET /things query parameter x";

describe("routes", () => {
  const change = (edit) => ids(doc(), doc(edit));

  it("finds nothing between a document and itself", () => assert.deepEqual(change(() => {}), []));
  it("breaks when a path goes", () => {
    assert.deepEqual(change((d) => { d.paths = { "/objects": d.paths["/things"] }; }), ["GET /things: removed"]);
  });
  it("breaks when a method goes", () => {
    assert.deepEqual(change((d) => { d.paths["/things"] = { post: d.paths["/things"].get }; }), ["GET /things: removed"]);
  });
  it("allows a new path and a new method", () => {
    assert.deepEqual(change((d, op) => {
      d.paths["/more"] = { get: op };
      d.paths["/things"].post = op;
    }), []);
  });
  it("breaks when the operationId, security or address changes", () => {
    assert.deepEqual(change((_, op) => { op.operationId = "things"; }), ["GET /things: operationId listThings → things"]);
    assert.deepEqual(change((_, op) => { op.security = [{ other: [] }]; }), ['GET /things: security [{"apiKey":[]}] → [{"other":[]}]']);
    assert.deepEqual(change((d) => { d.servers = [{ url: "/api/v2" }]; }), ["servers: /api/v1 removed"]);
    assert.deepEqual(change((d) => { d.components.securitySchemes.apiKey.scheme = "basic"; }), ["security scheme apiKey: changed"]);
  });
  it("allows any change of prose", () => {
    assert.deepEqual(change((d, op) => {
      d.info.description = "New";
      Object.assign(op, { summary: "New", description: "New", tags: ["New"] });
      op.responses[200].description = "New";
      d.components.schemas.Thing.properties.id = { type: "string", description: "New", example: "x" };
      d.components.securitySchemes.apiKey.description = "New";
    }), []);
  });
});

describe("parameters", () => {
  const given = (...parameters) => doc((_, op) => { op.parameters = parameters; });
  const x = { name: "x", in: "query", required: false, schema: string };

  it("breaks when one goes, or is renamed", () => {
    assert.deepEqual(ids(given(x), given()), [`${PARAMETER}: removed`]);
    assert.deepEqual(ids(given(x), given({ ...x, name: "y" })), [`${PARAMETER}: removed`]);
  });
  it("breaks when one becomes required, or a required one is new", () => {
    assert.deepEqual(ids(given(x), given({ ...x, required: true })), [`${PARAMETER}: is now required`]);
    assert.deepEqual(ids(given(), given({ ...x, required: true })), [`${PARAMETER}: is new and required`]);
  });
  it("allows a new optional one, and one no longer required", () => {
    assert.deepEqual(ids(given(), given(x)), []);
    assert.deepEqual(ids(given({ ...x, required: true }), given(x)), []);
  });
  it("breaks when one takes another type, format or fewer values", () => {
    assert.deepEqual(inQuery(string, number), [`${PARAMETER}: type string → number`]);
    assert.deepEqual(inQuery(string, { ...string, format: "uuid" }), [`${PARAMETER}: format none → uuid`]);
    assert.deepEqual(inQuery(closed("a", "b"), closed("a")), [`${PARAMETER}: value "b" removed`]);
    assert.deepEqual(inQuery(string, closed("a")), [`${PARAMETER}: any string → only "a"`]);
  });
  it("allows one to take more", () => {
    assert.deepEqual(inQuery(closed("a"), closed("a", "b")), []);
    assert.deepEqual(inQuery(closed("a"), string), []);
    assert.deepEqual(inQuery({ type: "integer" }, number), []);
    assert.deepEqual(inQuery({ ...string, format: "uuid" }, string), []);
  });
  it("breaks when a limit tightens, not when it loosens", () => {
    const limit = { type: "integer", minimum: 1, maximum: 100 };
    assert.deepEqual(inQuery(limit, { ...limit, maximum: 50 }), [`${PARAMETER}: maximum 100 → 50`]);
    assert.deepEqual(inQuery(limit, { ...limit, minimum: 2 }), [`${PARAMETER}: minimum 1 → 2`]);
    assert.deepEqual(inQuery(string, { ...string, maxLength: 5 }), [`${PARAMETER}: maxLength none → 5`]);
    assert.deepEqual(inQuery(limit, { type: "integer", minimum: 0, maximum: 1000 }), []);
    assert.deepEqual(inQuery(limit, { type: "integer" }), []);
  });
  it("breaks when a default changes, not when one is documented", () => {
    assert.deepEqual(inQuery({ ...number, default: 5 }, { ...number, default: 6 }), [`${PARAMETER}: default 5 → 6`]);
    assert.deepEqual(inQuery(number, { ...number, default: 5 }), []);
  });
  it("allows a pattern more words to choose from, and nothing else", () => {
    const pattern = (text) => ({ ...string, pattern: text });
    assert.deepEqual(inQuery(pattern("^\\d+ (pc|ly)$"), pattern("^\\d+ (pc|kpc|ly)$")), []);
    assert.deepEqual(inQuery(pattern("^\\d+ (pc)$"), string), []);
    assert.equal(inQuery(pattern("^\\d+ (pc|ly)$"), pattern("^\\d+ (pc)$")).length, 1);
    assert.equal(inQuery(pattern("^\\d+ (pc|ly)$"), pattern("^\\d (pc|ly)$")).length, 1);
    assert.equal(inQuery(string, pattern("^a$")).length, 1);
  });
});

describe("request bodies", () => {
  it("breaks when a field goes, is newly required, or is new and required", () => {
    const at = "GET /things body.a";
    assert.deepEqual(inBody(object({ a: string }), object({})), [`${at}: removed`]);
    assert.deepEqual(inBody(object({ a: string }, []), object({ a: string })), [`${at}: is now required`]);
    assert.deepEqual(inBody(object({}), object({ a: string })), [`${at}: is new and required`]);
  });
  it("allows a new optional field, and null where there was none", () => {
    assert.deepEqual(inBody(object({}), object({ a: string }, [])), []);
    assert.deepEqual(inBody(object({ a: string }), object({ a: orNull(string) })), []);
  });
  it("breaks when null, other fields or an alternative is refused", () => {
    assert.deepEqual(inBody(object({ a: orNull(string) }), object({ a: string })), ["GET /things body.a: can no longer be null"]);
    assert.deepEqual(inBody(object({}), { ...object({}), additionalProperties: false }), ["GET /things body{}: other properties are now refused"]);
    assert.deepEqual(inBody({ anyOf: [string, number] }, string), ["GET /things body: number removed"]);
  });
  it("breaks when a body becomes required or goes", () => {
    const body = (requestBody) => doc((_, op) => { if (requestBody) op.requestBody = requestBody; });
    const given = json(object({}));
    assert.deepEqual(ids(body(given), body({ ...given, required: true })), ["GET /things body: is now required"]);
    assert.deepEqual(ids(body(given), body()), ["GET /things body: removed"]);
    assert.deepEqual(ids(body(), body(given)), []);
  });
  it("breaks when a list may hold fewer", () => {
    const array = (maxItems) => ({ type: "array", items: string, maxItems });
    assert.deepEqual(inBody(array(100), array(50)), ["GET /things body: maxItems 100 → 50"]);
    assert.deepEqual(inBody(array(100), array(200)), []);
  });
});

describe("responses", () => {
  it("breaks when a field goes or isn't always given", () => {
    const thing = (schema) => doc((d) => { d.components.schemas.Thing = schema; });
    assert.deepEqual(ids(thing(object({ a: string, b: string })), thing(object({ a: string }))), ["Thing.b: removed"]);
    assert.deepEqual(ids(thing(object({ a: string })), thing(object({ a: string }, []))), ["Thing.a: is no longer always given"]);
    assert.deepEqual(ids(thing(object({ a: string })), thing(object({ a: string, b: string }))), []);
    assert.deepEqual(ids(thing(object({ a: string }, [])), thing(object({ a: string }))), []);
  });
  it("breaks when a type, format or nullability changes", () => {
    assert.deepEqual(inResponse(string, number), ["Thing.x: type string → number"]);
    assert.deepEqual(inResponse({ type: "integer" }, number), ["Thing.x: type integer → number"]);
    assert.deepEqual(inResponse({ ...string, format: "date" }, { ...string, format: "date-time" }), ["Thing.x: format date → date-time"]);
    assert.deepEqual(inResponse(string, orNull(string)), ["Thing.x: can now be null"]);
    assert.deepEqual(inResponse(orNull(string), string), ["Thing.x: can no longer be null"]);
    assert.deepEqual(inResponse(string, { type: ["string", "null"] }), ["Thing.x: can now be null"]);
    assert.deepEqual(inResponse(orNull(string), { type: ["string", "null"] }), []);
  });
  it("breaks when a unit changes", () => {
    assert.deepEqual(inResponse(literal("mas"), literal("arcsec")), ['Thing.x: "mas" → "arcsec"']);
    assert.deepEqual(inResponse(literal("pc"), string), ['Thing.x: "pc" → any string']);
    assert.deepEqual(inResponse(literal("mas"), { const: "mas" }), []);
  });
  it("breaks when a closed enum changes at all", () => {
    assert.deepEqual(inResponse(closed("a", "b"), closed("a", "b", "c")), ['Thing.x: value "c" added to a closed enum']);
    assert.deepEqual(inResponse(closed("a", "b"), closed("a")), ['Thing.x: value "b" removed']);
    assert.deepEqual(inResponse(closed("a", "b"), open("a", "b")), ["Thing.x: a closed enum is now open"]);
  });
  it("lets an open enum grow, never shrink or close", () => {
    assert.deepEqual(inResponse(open("a"), open("a", "b")), []);
    assert.deepEqual(inResponse(orNull(open("a")), orNull(open("a", "b"))), []);
    assert.deepEqual(inResponse(open("a", "b"), open("a")), ['Thing.x: value "b" removed']);
    assert.deepEqual(inResponse(open("a", "b"), closed("a", "b")), ["Thing.x: an open enum is now closed"]);
    assert.deepEqual(inResponse(open("a", "b"), string), ['Thing.x: "a", "b" or others → any string']);
  });
  it("allows a string's values to be listed", () => {
    assert.deepEqual(inResponse(string, open("a")), []);
    assert.deepEqual(inResponse(string, closed("a")), []);
  });
  it("breaks when a value's limits loosen", () => {
    assert.deepEqual(inResponse({ ...number, maximum: 1 }, { ...number, maximum: 2 }), ["Thing.x: maximum 1 → 2"]);
    assert.deepEqual(inResponse({ ...number, maximum: 2 }, { ...number, maximum: 1 }), []);
    assert.equal(inResponse({ ...string, pattern: "^a$" }, string).length, 1);
    assert.deepEqual(inResponse(string, { ...string, pattern: "^a$" }), []);
  });
  it("lets a parameter given back grow with the parameter", () => {
    const answer = (schema) => doc((_, op) => {
      op.responses[200] = json(object({ metadata: object({ query: object({ sort: schema }) }) }));
    });
    assert.deepEqual(ids(answer(closed("a")), answer(closed("a", "b"))), []);
    const named = (schema) => doc((d) => {
      d.components.schemas.ThingQuery = object({ sort: schema });
      d.components.schemas.Thing = object({ asked: ref("ThingQuery") });
    });
    assert.deepEqual(ids(named(closed("a")), named(closed("a", "b"))), []);
  });
  it("compares lists and maps by what they hold", () => {
    const array = (items) => ({ type: "array", items });
    const map = (additionalProperties) => ({ type: "object", additionalProperties });
    assert.deepEqual(inResponse(array(string), array(number)), ["Thing.x[]: type string → number"]);
    assert.deepEqual(inResponse(map(string), map(number)), ["Thing.x{}: type string → number"]);
  });
  it("compares the alternatives of a union by their kind", () => {
    const symmetric = object({ kind: literal("symmetric"), value: number });
    const range = (schema) => object({ kind: literal("range"), low: schema });
    assert.deepEqual(inResponse({ anyOf: [symmetric, range(number)] }, { anyOf: [range(number), symmetric] }), []);
    assert.deepEqual(inResponse({ anyOf: [symmetric, range(number)] }, { anyOf: [symmetric, range(string)] }), ['Thing.x (kind "range").low: type number → string']);
    assert.deepEqual(inResponse({ anyOf: [symmetric] }, { anyOf: [symmetric, range(number)] }), ['Thing.x: can now be kind "range"']);
    assert.deepEqual(inResponse({ oneOf: [symmetric, range(number)] }, symmetric), ['Thing.x: kind "range" removed']);
  });
  it("reads allOf as one object", () => {
    const both = { allOf: [ref("Base"), object({ b: string })] };
    const thing = (base) => doc((d) => { d.components.schemas = { Base: base, Thing: both }; });
    assert.deepEqual(ids(thing(object({ a: string })), thing(object({ a: string }))), []);
    assert.deepEqual(ids(thing(object({ a: string })), thing(object({ a: number }))), ["Thing.a: type string → number"]);
    assert.deepEqual(inResponse({ allOf: [ref("Thing"), { description: "The same" }] }, ref("Thing")), []);
  });
  it("follows a schema that holds itself", () => {
    const tree = (leaf) => doc((d) => { d.components.schemas.Thing = object({ leaf, next: orNull(ref("Thing")) }); });
    assert.deepEqual(ids(tree(string), tree(number)), ["Thing.leaf: type string → number"]);
  });
  it("reports a shared schema's break once, with every route that has it", () => {
    const two = (id) => doc((d, op) => {
      d.components.schemas.Thing = object({ id });
      d.paths["/more"] = { get: op };
    });
    assert.deepEqual(breaks(two(string), two(number)), [
      { id: "Thing.id: type string → number", routes: ["GET /things", "GET /more"] },
    ]);
  });
});

describe("statuses, errors and headers", () => {
  const answers = (extra) => doc((_, op) => { Object.assign(op.responses, extra); });

  it("breaks when a status goes, or a new one isn't an error", () => {
    assert.deepEqual(ids(answers({ 404: json(error("not_found")) }), answers({})), ["GET /things 404: removed"]);
    assert.deepEqual(ids(answers({}), answers({ 202: json(object({})) })), ["GET /things 202: is a new answer that isn't an error"]);
    assert.deepEqual(ids(answers({}), answers({ 404: json(error("not_found")) })), []);
  });
  it("breaks when an error code goes, not when one is added", () => {
    const one = answers({ 429: json(error("rate_limited")) });
    const two = answers({ 429: json({ anyOf: [error("rate_limited"), error("quota_exceeded")] }) });
    assert.deepEqual(ids(one, two), []);
    assert.deepEqual(ids(two, one), ['GET /things 429: error "quota_exceeded" removed']);
  });
  it("breaks when a content type or header goes", () => {
    const arrow = { content: { "application/vnd.apache.arrow.stream": { schema: { type: "string", format: "binary" } } } };
    assert.deepEqual(ids(answers({ 200: arrow }), answers({ 200: json(string) })), ["GET /things 200: application/vnd.apache.arrow.stream removed"]);
    const headers = (all) => answers({ 429: { ...json(error("rate_limited")), headers: all } });
    assert.deepEqual(ids(headers({ "Retry-After": { schema: string } }), headers({})), ["GET /things 429 header Retry-After: removed"]);
    assert.deepEqual(ids(headers({}), headers({ "Retry-After": { schema: string } })), []);
  });
});

describe("what it doesn't know", () => {
  it("is an error, never a pass", () => {
    assert.throws(() => inResponse(string, { ...string, contentEncoding: "base64" }), /contentEncoding/);
    assert.throws(() => inResponse(ref("Missing"), string), /Missing/);
    assert.throws(() => ids(doc(), doc((_, op) => { op.callbacks = {}; })), /callbacks/);
  });
});

describe("approvals", () => {
  const found = [{ id: "A.x: removed", routes: [] }, { id: "B.y: removed", routes: [] }];
  const approval = (id) => ({ break: id, reason: "Nobody used it", approved: "2026-12-29, the owner" });

  it("let through the break they name, and no other", () => {
    const { unapproved, allowed, stale } = judge(found, [approval("A.x: removed")]);
    assert.deepEqual([unapproved, allowed, stale], [[found[1]], [found[0]], []]);
  });
  it("are stale once they match nothing", () => {
    assert.deepEqual(judge([], [approval("A.x: removed")]).stale, [approval("A.x: removed")]);
  });
  it("need a reason and who approved them", () => {
    assert.throws(() => judge(found, [{ break: "A.x: removed", reason: "" }]), /reason/);
  });
});

describe("the released copy", () => {
  it("drops prose and compares as the document it came from does", () => {
    const full = doc((d) => {
      d.components.schemas.Thing = object({ description: { type: "string", description: "A field named description", example: "x" } });
    });
    const copy = released(full);
    assert.deepEqual(copy.components.schemas.Thing, object({ description: string }));
    assert.equal(JSON.stringify(copy).includes("A field"), false);
    assert.deepEqual(ids(full, copy), []);
    assert.deepEqual(ids(copy, full), []);
  });
  it("is what released.json holds, and approved.json is in form", () => {
    const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
    const copy = read("released.json");
    assert.deepEqual(released(copy), copy);
    assert.deepEqual(breaks(copy, copy), []);
    judge([], read("approved.json"));
  });
});
