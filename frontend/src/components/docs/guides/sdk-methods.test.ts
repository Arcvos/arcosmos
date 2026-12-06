import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Arcosmos, OPERATIONS, type OperationId } from "@arcosmos/sdk";
import { describe, expect, it } from "vite-plus/test";
import { SDK_ERRORS, SDK_GROUPS, WEBSITE_ERRORS, WEBSITE_ONLY } from "./sdk-methods";

const methods = SDK_GROUPS.flatMap((group) => group.methods.map((method) => ({ group, method })));

/** A file of the Python SDK. */
function python(path: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../../../../packages/python-sdk/${path}`, import.meta.url)),
    "utf8",
  );
}

/** The Python SDK's method for each operation, as its generator names them: `("objects", "get")`. */
function pythonMethods(): Map<string, string> {
  const source = python("scripts/generate.py");
  const table = source.slice(source.indexOf("METHODS = {"), source.indexOf("WEBSITE_ONLY ="));
  const found = new Map<string, string>();
  for (const [, op, resource, name] of table.matchAll(/"(\w+)": \("(\w+)", "(\w+)"\)/g)) {
    found.set(op!, `${resource}.${name}`);
  }
  return found;
}

/** The names a call spells out: `{ ra, dec, radius }` or `ra=..., dec=...`. */
function namedIn(call: string): string[] {
  const braces = call.match(/\{([^}]*)\}/)?.[1];
  if (braces) return braces.split(",").map((name) => name.trim());
  return [...call.matchAll(/(\w+)=/g)].map((match) => match[1]!);
}

describe("the SDKs' method reference", () => {
  it("lists every operation the SDKs have a method for, once", () => {
    const listed = methods.map(({ method }) => method.operation);
    expect(new Set(listed).size).toBe(listed.length);
    const expected = Object.keys(OPERATIONS).filter((op) => !WEBSITE_ONLY.includes(op));
    expect([...listed].sort()).toEqual(expected.sort());
  });

  it("gives each its route, and says which are paged", () => {
    for (const { method } of methods) {
      const spec = OPERATIONS[method.operation as OperationId];
      expect(method.route, method.operation).toBe(`${spec.method} ${spec.path}`);
      expect(method.paged ?? false, method.operation).toBe(spec.paged);
    }
  });

  it("names each GET's query parameters, as both SDKs spell them", () => {
    for (const { method } of methods) {
      const spec = OPERATIONS[method.operation as OperationId];
      if (spec.method !== "GET") continue;
      const required = namedIn(method.ts);
      expect(namedIn(method.python), method.operation).toEqual(required);
      expect([...required, ...(method.optional ?? [])].sort(), method.operation).toEqual(
        Object.keys(spec.query).sort(),
      );
    }
  });

  it("names the TypeScript SDK's methods", () => {
    const astro = new Arcosmos({ apiKey: "arc_test" }) as unknown as Record<
      string,
      Record<string, unknown>
    >;
    for (const { group, method } of methods) {
      const [resource, name] = method.ts.slice(0, method.ts.indexOf("(")).split(".");
      expect(resource, method.operation).toBe(group.ts);
      expect(typeof astro[resource!]?.[name!], method.ts).toBe("function");
    }
  });

  it("names the Python SDK's methods", () => {
    const named = pythonMethods();
    for (const { group, method } of methods) {
      const call = method.python.slice(0, method.python.indexOf("("));
      expect(call.split(".")[0], method.operation).toBe(group.python);
      expect(call, method.operation).toBe(named.get(method.operation));
    }
  });
});

describe("the SDKs' errors", () => {
  it("are every code a key's requests can meet, each with its Python class", () => {
    const source = python("src/arcosmos/errors.py");
    const table = source.slice(source.indexOf("ERROR_CLASSES"), source.indexOf("__all__"));
    const classes = new Map(
      [...table.matchAll(/"(\w+)": (\w+),/g)].map(([, code, name]) => [code!, name!]),
    );
    expect(classes.size).toBeGreaterThan(0);
    for (const error of SDK_ERRORS) expect(error.python, error.code).toBe(classes.get(error.code));
    const listed = [...SDK_ERRORS.map((e) => e.code), ...WEBSITE_ERRORS];
    expect(listed.sort()).toEqual([...classes.keys()].sort());
  });
});
