// The API's OpenAPI document, read over the API binding. Only server code imports this
// module (the relay at routes/docs/api/openapi[.]json.ts, the reference's server function in
// server/docs.ts): a module the browser's build reaches must not import ./api.
import { apiFetch, apiOrigin } from "./api";

/** Where the API mounts v1 (V1_BASE in api/src/v1/index.ts). */
export const V1_BASE = "/api/v1";

/** A schema, as far as the reference reads one. */
export interface Schema {
  $ref?: string;
  type?: string | string[];
  enum?: unknown[];
  default?: unknown;
  example?: unknown;
  minimum?: number;
  maximum?: number;
  items?: Schema;
  anyOf?: Schema[];
}

export interface Parameter {
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  schema?: Schema;
}

export interface Media {
  schema?: Schema;
}

export interface Operation {
  operationId?: string;
  summary?: string;
  description?: string;
  tags?: string[];
  parameters?: Parameter[];
  requestBody?: { description?: string; required?: boolean; content?: Record<string, Media> };
  responses?: Record<string, { description?: string; content?: Record<string, Media> }>;
}

export interface OpenApiDocument {
  info: { title: string; version: string; description?: string };
  servers?: { url: string }[];
  tags?: { name: string; description?: string }[];
  paths: Record<string, Record<string, Operation>>;
}

/**
 * The API's OpenAPI document, its servers made absolute: the document names its server
 * relative to the API (/api/v1), which on this site would mean the frontend.
 */
export async function fetchOpenApiDocument(): Promise<OpenApiDocument> {
  const res = await apiFetch(new URL(`${V1_BASE}/openapi.json`, apiOrigin()));
  if (!res.ok) throw new Error(`the API answered ${res.status}`);
  const document = (await res.json()) as OpenApiDocument;
  document.servers = (document.servers ?? [{ url: V1_BASE }]).map((server) => ({
    ...server,
    url: new URL(server.url, apiOrigin()).href,
  }));
  return document;
}
