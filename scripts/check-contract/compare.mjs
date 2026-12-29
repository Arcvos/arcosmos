// Finds what would break a client between two versions of the API's OpenAPI document, by the
// policy in its Versioning section (VERSIONING in api/src/v1/index.ts). Pure functions:
// check-contract.mjs runs them, compare.test.mjs holds each rule.
//
// Two directions, with opposite rules:
//   - a request may accept more than it did, never less;
//   - a response may say more than it did (new fields, new values of an open enum), never
//     less, nor anything a client was told it wouldn't.
//
// A keyword this file doesn't know is an error, so a new kind of schema can't slip past.

/** Text about a schema. It has no rule here: a changed meaning needs a person to notice. */
const PROSE = new Set(["description", "example", "examples", "title", "deprecated"]);
/** Limits where a lower number allows more, and where a higher one does. */
const LOWER_BOUNDS = ["minimum", "exclusiveMinimum", "minLength", "minItems"];
const UPPER_BOUNDS = ["maximum", "exclusiveMaximum", "maxLength", "maxItems"];
const KEYWORDS = new Set([
  ...PROSE, ...LOWER_BOUNDS, ...UPPER_BOUNDS,
  "$ref", "type", "format", "pattern", "enum", "const", "default",
  "properties", "required", "additionalProperties", "items", "anyOf", "oneOf", "allOf", "discriminator",
]);
/** Properties whose single value says which kind of object it is, in a union. */
const DISCRIMINATORS = ["kind", "status", "method", "code"];
const METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

const show = (value) => JSON.stringify(value);
const list = (values) => values.map(show).join(", ");

function known(object, keys, where) {
  for (const key of Object.keys(object)) {
    if (!keys.has(key)) throw new Error(`${where}: "${key}" isn't handled by scripts/check-contract/compare.mjs`);
  }
}

function resolve(doc, object, where) {
  let found = object;
  while (found.$ref) {
    const ref = found.$ref;
    found = ref.split("/").slice(1).reduce((at, key) => at?.[key], doc);
    if (!found) throw new Error(`${where}: ${ref} isn't in the document`);
  }
  return found;
}

// --- One form for every schema -----------------------------------------------------------

/**
 * A schema as what it allows: null or not, and a list of alternatives, each of one type.
 * References are followed, allOf merged, and an open enum (its values or any other string,
 * openEnum() in api/src/v1/open-enums.ts) becomes one string with `open`.
 */
function normalize(doc, schema, where) {
  if (schema === true || (typeof schema === "object" && Object.keys(schema).every((key) => PROSE.has(key)))) {
    return { nullable: true, options: [{ type: "anything" }] };
  }
  known(schema, KEYWORDS, where);
  if (schema.$ref) {
    const found = normalize(doc, resolve(doc, schema, where), where);
    const name = schema.$ref.split("/").pop();
    return { ...found, options: found.options.map((option) => ({ name, ...option })) };
  }
  if (schema.allOf) {
    const { allOf, ...own } = schema;
    const parts = allOf.map((part) => normalize(doc, part, where));
    if (Object.keys(own).some((key) => !PROSE.has(key))) parts.push(normalize(doc, own, where));
    return parts.filter((part) => part.options[0]?.type !== "anything").reduce((a, b) => merge(a, b, where));
  }
  const union = schema.anyOf ?? schema.oneOf;
  if (union) {
    const parts = union.map((part) => normalize(doc, part, where));
    const options = parts.flatMap((part) => part.options);
    return { nullable: parts.some((part) => part.nullable), options: openEnum(options) };
  }
  const values = schema.enum ?? ("const" in schema ? [schema.const] : undefined);
  const types = [schema.type ?? (values && typeof values.find((v) => v !== null)) ?? "anything"].flat();
  const nullable = types.includes("null") || (values?.includes(null) ?? false);
  const { type: _type, const: _const, enum: _enum, ...rest } = schema;
  return {
    nullable,
    options: types.filter((type) => type !== "null").map((type) => ({
      ...rest,
      type,
      ...(values && { enum: values.filter((v) => v !== null) }),
    })),
  };
}

function openEnum(options) {
  const listed = options.find((o) => o.type === "string" && o.enum);
  const other = options.find((o) => o.type === "string" && !o.enum && !o.pattern && !o.format);
  if (!listed || !other) return options;
  return options.filter((o) => o !== other).map((o) => (o === listed ? { ...o, open: true } : o));
}

/** Both of two schemas at once. Only objects are merged, all the API's allOf does. */
function merge(a, b, where) {
  const [x, y] = [a.options[0], b.options[0]];
  if (a.options.length !== 1 || b.options.length !== 1 || x.type !== "object" || y.type !== "object") {
    throw new Error(`${where}: an allOf of anything but objects isn't handled`);
  }
  const { name: _x, ...first } = x;
  const { name: _y, ...second } = y;
  return {
    nullable: a.nullable && b.nullable,
    options: [{
      ...first, ...second,
      properties: { ...x.properties, ...y.properties },
      required: [...new Set([...(x.required ?? []), ...(y.required ?? [])])],
    }],
  };
}

/** What names an alternative of a union, so the same one is compared across versions. */
function optionKey(doc, option, where) {
  const single = (schema) => {
    const values = schema && normalize(doc, schema, where).options[0];
    return values?.enum?.length === 1 && !values.open ? values.enum[0] : undefined;
  };
  if (option.type === "object") {
    const error = option.properties?.error && normalize(doc, option.properties.error, where).options[0];
    const code = single(error?.properties?.code);
    if (code !== undefined) return `error "${code}"`;
    for (const name of DISCRIMINATORS) {
      const value = single(option.properties?.[name]);
      if (value !== undefined) return `${name} "${value}"`;
    }
  }
  // An integer among a union's numbers is still a number.
  return option.type === "integer" ? "number" : option.type;
}

function byKey(doc, options, where) {
  const found = new Map();
  for (const option of options) {
    const key = optionKey(doc, option, where);
    let unique = key;
    for (let n = 2; found.has(unique); n++) unique = `${key} (${n})`;
    found.set(unique, option);
  }
  return found;
}

// --- Schemas -----------------------------------------------------------------------------

/**
 * Compares a schema's two versions. `at` is where it is, restarting at each named schema
 * (`ApiKey.connection`), so a break in one is reported once however many routes give it.
 * `ctx.echo` marks a request parameter given back, whose values grow as the parameter's do.
 */
function compareSchemas(ctx, before, after, at) {
  const old = normalize(ctx.before, before, at);
  const now = normalize(ctx.after, after, at);

  if (old.nullable !== now.nullable) {
    if (!now.nullable) ctx.report(at, "can no longer be null");
    else if (!ctx.request) ctx.report(at, "can now be null");
  }
  if (old.options.length === 1 && now.options.length === 1) {
    compareOptions(ctx, old.options[0], now.options[0], at);
    return;
  }
  const olds = byKey(ctx.before, old.options, at);
  const nows = byKey(ctx.after, now.options, at);
  for (const [key, option] of olds) {
    const match = nows.get(key);
    if (match) compareOptions(ctx, option, match, olds.size > 1 ? `${at} (${key})` : at);
    else ctx.report(at, `${key} removed`);
  }
  for (const key of nows.keys()) {
    // An error status may gain codes: a client falls back to the status.
    if (!olds.has(key) && !ctx.request && !ctx.error) ctx.report(at, `can now be ${key}`);
  }
}

function compareOptions(ctx, old, now, at) {
  if (old.name && old.name === now.name) {
    at = old.name;
    const visit = `${ctx.request} ${ctx.echo} ${at} ${optionKey(ctx.before, old, at)}`;
    if (ctx.seen.has(visit)) return;
    ctx.seen.add(visit);
  }
  if (old.name?.endsWith("Query")) ctx = { ...ctx, echo: true };
  if (old.type !== now.type) {
    const wider = ctx.request && (now.type === "anything" || (old.type === "integer" && now.type === "number"));
    if (!wider) ctx.report(at, `type ${old.type} → ${now.type}`);
    return;
  }
  if (old.format !== now.format && !(ctx.request ? now.format === undefined : old.format === undefined)) {
    ctx.report(at, `format ${old.format ?? "none"} → ${now.format ?? "none"}`);
  }
  compareEnums(ctx, old, now, at);
  comparePatterns(ctx, old, now, at);
  compareBounds(ctx, old, now, at);
  if (ctx.request && "default" in old && show(old.default) !== show(now.default)) {
    ctx.report(at, `default ${show(old.default)} → ${show(now.default) ?? "none"}`);
  }
  if (old.type === "array") {
    if (old.items && now.items) compareSchemas(ctx, old.items, now.items, `${at}[]`);
    else if (Boolean(old.items) !== Boolean(now.items)) ctx.report(`${at}[]`, "its items' schema was added or removed");
  }
  if (old.type === "object") compareObjects(ctx, old, now, at);
}

function compareEnums(ctx, old, now, at) {
  if (!old.enum) {
    if (now.enum && ctx.request && !now.open) ctx.report(at, `any ${old.type} → only ${list(now.enum)}`);
    return;
  }
  if (!now.enum) {
    if (!ctx.request) ctx.report(at, `${list(old.enum)}${old.open ? " or others" : ""} → any ${now.type}`);
    return;
  }
  const removed = old.enum.filter((v) => !now.enum.includes(v));
  const added = now.enum.filter((v) => !old.enum.includes(v));
  if (old.enum.length === 1 && now.enum.length === 1 && removed.length && !old.open && !now.open) {
    ctx.report(at, `${show(old.enum[0])} → ${show(now.enum[0])}`);
    return;
  }
  if (removed.length) ctx.report(at, `value ${list(removed)} removed`);
  if (ctx.request) return;
  if (added.length && !old.open && !ctx.echo) ctx.report(at, `value ${list(added)} added to a closed enum`);
  if (Boolean(old.open) !== Boolean(now.open)) {
    ctx.report(at, old.open ? "an open enum is now closed" : "a closed enum is now open");
  }
}

/** A pattern's words in alternation, `(arcsec|deg)`, set apart from the rest of it. */
function patternWords(pattern) {
  const groups = [];
  const frame = pattern.replace(/\((\?:)?([\w-]+(?:\|[\w-]+)*)\)/g, (_, plain, words) => {
    groups.push(words.split("|"));
    return `(${plain ?? ""}#)`;
  });
  return { frame, groups };
}

/** Whether a pattern takes everything another did: the same but for more words to choose from. */
function takesMore(old, now) {
  const [a, b] = [patternWords(old), patternWords(now)];
  return a.frame === b.frame && a.groups.every((words, i) => words.every((word) => b.groups[i].includes(word)));
}

function comparePatterns(ctx, old, now, at) {
  if (old.pattern === now.pattern) return;
  if (ctx.request ? now.pattern === undefined : old.pattern === undefined) return;
  if ((ctx.request || ctx.echo) && old.pattern && now.pattern && takesMore(old.pattern, now.pattern)) return;
  ctx.report(at, `pattern ${old.pattern ?? "none"} → ${now.pattern ?? "none"}`);
}

/** A request's limits may loosen and a response's tighten. A parameter given back follows its request. */
function compareBounds(ctx, old, now, at) {
  if (ctx.echo) return;
  for (const [bounds, none] of [[LOWER_BOUNDS, -Infinity], [UPPER_BOUNDS, Infinity]]) {
    for (const bound of bounds) {
      const [was, is] = [old[bound] ?? none, now[bound] ?? none];
      if (was === is) continue;
      const narrowed = none < 0 ? is > was : is < was;
      if (narrowed === ctx.request) ctx.report(at, `${bound} ${old[bound] ?? "none"} → ${now[bound] ?? "none"}`);
    }
  }
}

function compareObjects(ctx, old, now, at) {
  const [before, after] = [old.properties ?? {}, now.properties ?? {}];
  const was = new Set(old.required);
  const is = new Set(now.required);
  for (const [field, schema] of Object.entries(before)) {
    const place = `${at}.${field}`;
    if (!(field in after)) {
      ctx.report(place, "removed");
      continue;
    }
    if (ctx.request && is.has(field) && !was.has(field)) ctx.report(place, "is now required");
    if (!ctx.request && was.has(field) && !is.has(field)) ctx.report(place, "is no longer always given");
    const inner = field === "query" && at.endsWith(".metadata") ? { ...ctx, echo: true } : ctx;
    compareSchemas(inner, schema, after[field], place);
  }
  for (const field of Object.keys(after)) {
    if (ctx.request && !(field in before) && is.has(field)) ctx.report(`${at}.${field}`, "is new and required");
  }
  compareOthers(ctx, old.additionalProperties, now.additionalProperties, `${at}{}`);
}

/** Properties an object may have beyond those it lists. */
function compareOthers(ctx, old, now, at) {
  if (typeof old === "object" && typeof now === "object") compareSchemas(ctx, old, now, at);
  else if (ctx.request && now === false && old !== false) ctx.report(at, "other properties are now refused");
  else if (typeof old === "object" && !ctx.request) ctx.report(at, "its values' schema was removed");
  else if (typeof now === "object" && ctx.request && old !== false) ctx.report(at, "other properties now have a schema");
}

// --- Routes ------------------------------------------------------------------------------

const PATH_KEYS = new Set([...METHODS, "parameters", "summary", "description"]);
const OPERATION_KEYS = new Set([
  "operationId", "tags", "summary", "description", "deprecated", "parameters", "requestBody", "responses", "security",
]);
const PARAMETER_KEYS = new Set(["name", "in", "required", "schema", "description", "example", "examples", "deprecated"]);
const BODY_KEYS = new Set(["required", "content", "description"]);
const RESPONSE_KEYS = new Set(["description", "headers", "content"]);
const MEDIA_KEYS = new Set(["schema", "example", "examples"]);
const HEADER_KEYS = new Set(["description", "schema", "required", "example", "examples", "deprecated"]);
const DOCUMENT_KEYS = new Set(["openapi", "info", "servers", "security", "tags", "components", "paths", "webhooks"]);

function operationsOf(doc) {
  known(doc, DOCUMENT_KEYS, "the document");
  if (Object.keys(doc.webhooks ?? {}).length) throw new Error("webhooks aren't handled");
  const found = new Map();
  for (const [path, item] of Object.entries(doc.paths)) {
    known(item, PATH_KEYS, path);
    for (const method of METHODS.filter((m) => m in item)) {
      const operation = item[method];
      const name = `${method.toUpperCase()} ${path}`;
      known(operation, OPERATION_KEYS, name);
      const parameters = new Map([...(item.parameters ?? []), ...(operation.parameters ?? [])].map((given) => {
        const parameter = resolve(doc, given, name);
        known(parameter, PARAMETER_KEYS, `${name} ${parameter.name}`);
        return [`${parameter.in} parameter ${parameter.name}`, parameter];
      }));
      found.set(name, { ...operation, parameters, security: operation.security ?? doc.security ?? [] });
    }
  }
  return found;
}

/** A schema's content types, each with its schema. */
function mediaOf(content, where) {
  return Object.entries(content ?? {}).map(([type, media]) => {
    known(media, MEDIA_KEYS, `${where} ${type}`);
    return [type, media.schema ?? {}];
  });
}

function compareContent(ctx, old, now, at) {
  const after = new Map(mediaOf(now, at));
  for (const [type, schema] of mediaOf(old, at)) {
    if (after.has(type)) compareSchemas(ctx, schema, after.get(type), at);
    else ctx.report(at, `${type} removed`);
  }
}

function compareOperations(ctx, old, now, name) {
  const request = { ...ctx, request: true };
  if (old.operationId !== now.operationId) ctx.report(name, `operationId ${old.operationId} → ${now.operationId}`);
  if (show(old.security) !== show(now.security)) ctx.report(name, `security ${show(old.security)} → ${show(now.security)}`);

  for (const [key, parameter] of old.parameters) {
    const match = now.parameters.get(key);
    const at = `${name} ${key}`;
    if (!match) {
      ctx.report(at, "removed");
      continue;
    }
    if (match.required && !parameter.required) ctx.report(at, "is now required");
    compareSchemas(request, parameter.schema, match.schema, at);
  }
  for (const [key, parameter] of now.parameters) {
    if (parameter.required && !old.parameters.has(key)) ctx.report(`${name} ${key}`, "is new and required");
  }

  const [bodyWas, bodyIs] = [[old, ctx.before], [now, ctx.after]].map(([operation, doc]) => {
    const body = operation.requestBody && resolve(doc, operation.requestBody, name);
    if (body) known(body, BODY_KEYS, `${name} body`);
    return body;
  });
  if (bodyIs?.required && !bodyWas?.required) ctx.report(`${name} body`, "is now required");
  if (bodyWas && !bodyIs) ctx.report(`${name} body`, "removed");
  if (bodyWas && bodyIs) compareContent(request, bodyWas.content, bodyIs.content, `${name} body`);

  for (const [status, given] of Object.entries(old.responses)) {
    const at = `${name} ${status}`;
    if (!now.responses[status]) {
      ctx.report(at, "removed");
      continue;
    }
    const [was, is] = [resolve(ctx.before, given, at), resolve(ctx.after, now.responses[status], at)];
    for (const response of [was, is]) known(response, RESPONSE_KEYS, at);
    const response = { ...ctx, error: Number(status) >= 400 };
    compareContent(response, was.content, is.content, at);
    for (const [header, before] of Object.entries(was.headers ?? {})) {
      const after = is.headers?.[header];
      known(before, HEADER_KEYS, `${at} header ${header}`);
      if (!after) ctx.report(`${at} header ${header}`, "removed");
      else {
        known(after, HEADER_KEYS, `${at} header ${header}`);
        compareSchemas(response, before.schema, after.schema, `${at} header ${header}`);
      }
    }
  }
  for (const status of Object.keys(now.responses)) {
    // A new error status is one a client's fallback already meets; a new success isn't.
    if (!(status in old.responses) && Number(status) < 400) ctx.report(`${name} ${status}`, "is a new answer that isn't an error");
  }
}

/**
 * Every change from `before` to `after` that would break a client, as { id, routes }.
 * The id says where and what, so approving one approves nothing else.
 */
export function breaks(before, after) {
  const found = new Map();
  const reporter = (route) => (at, what) => {
    const id = `${at}: ${what}`;
    if (!found.has(id)) found.set(id, new Set());
    if (route) found.get(id).add(route);
  };
  const report = reporter();
  const urls = (doc) => (doc.servers ?? []).map((server) => server.url);
  for (const url of urls(before).filter((u) => !urls(after).includes(u))) report("servers", `${url} removed`);
  const schemes = (doc) => stripScheme(doc.components?.securitySchemes ?? {});
  for (const [name, scheme] of Object.entries(schemes(before))) {
    const now = schemes(after)[name];
    if (show(scheme) !== show(now)) report(`security scheme ${name}`, now ? "changed" : "removed");
  }

  const nows = operationsOf(after);
  for (const [name, old] of operationsOf(before)) {
    const now = nows.get(name);
    if (!now) {
      report(name, "removed");
      continue;
    }
    // Compared afresh for each route, so a break names every route that has it.
    compareOperations(
      { before, after, report: reporter(name), request: false, echo: false, error: false, seen: new Set() },
      old, now, name,
    );
  }
  return [...found].map(([id, routes]) => ({ id, routes: [...routes] }));
}

function stripScheme(schemes) {
  return Object.fromEntries(Object.entries(schemes).map(([name, { description: _, ...scheme }]) => [name, scheme]));
}

/**
 * Sorts breaks by the approved ones: those left over fail, and so does an approval that
 * matches nothing, which would otherwise wait there to let a later break through.
 */
export function judge(found, approved) {
  for (const entry of approved) {
    for (const key of ["break", "reason", "approved"]) {
      if (typeof entry[key] !== "string" || !entry[key].trim()) {
        throw new Error(`approved.json: each entry needs "break", "reason" and "approved": ${show(entry)}`);
      }
    }
  }
  const ids = new Set(approved.map((entry) => entry.break));
  const all = new Set(found.map((b) => b.id));
  return {
    unapproved: found.filter((b) => !ids.has(b.id)),
    allowed: found.filter((b) => ids.has(b.id)),
    stale: approved.filter((entry) => !all.has(entry.break)),
  };
}

// --- The released copy -------------------------------------------------------------------

/**
 * A document with only what the comparison reads: no descriptions, examples or tags. It
 * keeps the copy small, and its diff in review to what changed for a client.
 */
export function released(doc) {
  const fields = (schemas) => Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, bare(schema)]));
  const bare = (schema) => {
    if (typeof schema !== "object") return schema;
    const kept = {};
    for (const [key, value] of Object.entries(schema)) {
      if (PROSE.has(key)) continue;
      if (key === "properties") kept[key] = fields(value);
      else if (["anyOf", "oneOf", "allOf"].includes(key)) kept[key] = value.map(bare);
      else if (key === "items" || key === "additionalProperties") kept[key] = bare(value);
      else kept[key] = value;
    }
    return kept;
  };
  const without = ({ description: _d, summary: _s, tags: _t, example: _e, examples: _x, ...rest }) => rest;
  const content = (types) => Object.fromEntries(Object.entries(types).map(([type, media]) => [type, { schema: bare(media.schema ?? {}) }]));
  const parameter = (p) => (p.$ref ? p : { ...without(p), schema: bare(p.schema) });
  const response = (r) => (r.$ref ? r : {
    ...(r.headers && { headers: Object.fromEntries(Object.entries(r.headers).map(([name, h]) => [name, { ...without(h), schema: bare(h.schema) }])) }),
    ...(r.content && { content: content(r.content) }),
  });
  const operation = (o) => ({
    ...without(o),
    ...(o.parameters && { parameters: o.parameters.map(parameter) }),
    ...(o.requestBody && { requestBody: o.requestBody.$ref ? o.requestBody : { ...without(o.requestBody), content: content(o.requestBody.content) } }),
    responses: Object.fromEntries(Object.entries(o.responses).map(([status, r]) => [status, response(r)])),
  });
  const { securitySchemes, schemas, parameters } = doc.components ?? {};
  return {
    openapi: doc.openapi,
    servers: (doc.servers ?? []).map(({ url }) => ({ url })),
    security: doc.security,
    components: {
      ...(securitySchemes && { securitySchemes: stripScheme(securitySchemes) }),
      ...(schemas && { schemas: fields(schemas) }),
      ...(parameters && Object.keys(parameters).length && {
        parameters: Object.fromEntries(Object.entries(parameters).map(([name, p]) => [name, parameter(p)])),
      }),
    },
    paths: Object.fromEntries(Object.entries(doc.paths).map(([path, item]) => [
      path,
      Object.fromEntries(Object.entries(item).filter(([key]) => key !== "summary" && key !== "description")
        .map(([key, value]) => [key, key === "parameters" ? value.map(parameter) : operation(value)])),
    ])),
  };
}
