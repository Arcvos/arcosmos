// The API reference at /docs/api, written out on the server from the API's OpenAPI document
// (server/openapi.ts), so search engines and readers without JavaScript get every route.
import { createServerFn } from "@tanstack/react-start";
import { apiOrigin } from "./api";
import { V1_BASE, fetchOpenApiDocument } from "./openapi";
import type { Operation, Schema } from "./openapi";

const METHODS = ["get", "post", "put", "patch", "delete"] as const;

/** A schema's name, from its reference: `#/components/schemas/Star` is `Star`. */
function refName(schema: Schema | undefined): string | null {
  if (!schema) return null;
  if (schema.$ref) return schema.$ref.split("/").at(-1) ?? null;
  if (schema.anyOf) {
    const names = schema.anyOf.map(refName).filter((n): n is string => n !== null);
    return names.length > 0 ? names.join(" or ") : null;
  }
  return null;
}

/** A parameter's type as the reference prints it: "string", "integer, 1 to 1000", "true". */
function typeOf(schema: Schema | undefined): string {
  if (!schema) return "";
  if (schema.enum) return schema.enum.map((v) => String(v)).join(" | ");
  const type = Array.isArray(schema.type) ? schema.type.join(" or ") : (schema.type ?? "");
  const range =
    schema.minimum !== undefined && schema.maximum !== undefined
      ? `, ${schema.minimum} to ${schema.maximum}`
      : "";
  return `${type}${range}`;
}

/** A value from the document as text: strings as they are, anything else as JSON. */
function textOf(value: unknown): string | null {
  if (value === undefined) return null;
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** One operation as the reference writes it out. */
function operationOf(method: string, path: string, op: Operation, tag: string) {
  return {
    id: op.operationId ?? `${method}-${path}`,
    method: method.toUpperCase(),
    path,
    tag,
    summary: op.summary ?? `${method.toUpperCase()} ${path}`,
    description: op.description ?? "",
    parameters: (op.parameters ?? [])
      .filter((p) => p.in === "path" || p.in === "query")
      .map((p) => ({
        name: p.name,
        in: p.in,
        required: p.required ?? false,
        description: p.description ?? "",
        type: typeOf(p.schema),
        example: textOf(p.schema?.example),
        default: textOf(p.schema?.default),
      })),
    body: op.requestBody
      ? {
          description: op.requestBody.description ?? "",
          required: op.requestBody.required ?? false,
          schema: refName(op.requestBody.content?.["application/json"]?.schema),
        }
      : null,
    responses: Object.entries(op.responses ?? {}).map(([status, r]) => ({
      status,
      description: r.description ?? "",
      schema: refName(r.content?.["application/json"]?.schema),
    })),
  };
}

export type ReferenceOperation = ReturnType<typeof operationOf>;
type Response = ReferenceOperation["responses"][number];

/** A response as the same on every route that gives it: its status, words and schema. */
function responseKey(r: Response) {
  return JSON.stringify([r.status, r.description, r.schema]);
}

/**
 * The responses most routes share (the errors of a missing key, a rate limit or an outage),
 * written once: those that more than half the routes give, word for word. A route whose
 * response differs (the account routes' 429) keeps its own.
 */
function commonResponses(operations: ReferenceOperation[]) {
  const counts = new Map<string, { response: Response; count: number }>();
  for (const r of operations.flatMap((o) => o.responses)) {
    const entry = counts.get(responseKey(r)) ?? { response: r, count: 0 };
    entry.count += 1;
    counts.set(responseKey(r), entry);
  }
  return [...counts.values()]
    .filter((e) => e.count > operations.length / 2)
    .map((e) => e.response)
    .sort((a, b) => a.status.localeCompare(b.status));
}

/**
 * The reference as the page writes it out: the API's introduction, then its routes by tag,
 * in the document's order. Every description stays markdown, for the page to render.
 */
export const apiReference = createServerFn({ method: "GET" }).handler(async () => {
  const document = await fetchOpenApiDocument();
  const operations = Object.entries(document.paths).flatMap(([path, item]) =>
    METHODS.flatMap((method) => {
      const op = item[method];
      return op ? [operationOf(method, path, op, op.tags?.[0] ?? "Other")] : [];
    }),
  );
  const common = commonResponses(operations);
  const shared = new Set(common.map(responseKey));
  const tags: { name: string; description?: string }[] = [
    ...(document.tags ?? []),
    ...[...new Set(operations.map((o) => o.tag))]
      .filter((name) => !document.tags?.some((t) => t.name === name))
      .map((name) => ({ name })),
  ];
  return {
    title: document.info.title,
    version: document.info.version,
    introduction: document.info.description ?? "",
    server: document.servers?.[0]?.url ?? new URL(V1_BASE, apiOrigin()).href,
    common,
    groups: tags
      .map((tag) => ({
        name: tag.name,
        description: tag.description ?? "",
        operations: operations
          .filter((o) => o.tag === tag.name)
          .map((o) => ({
            ...o,
            responses: o.responses.filter((r) => !shared.has(responseKey(r))),
            sharesCommon: o.responses.some((r) => shared.has(responseKey(r))),
          })),
      }))
      .filter((group) => group.operations.length > 0),
  };
});
