// The shapes of /api/v1/api-keys: a key, its usage, and an account's keys.
import { z } from '@hono/zod-openapi'
import { orNull, PageSchema } from './schemas.ts'

const metadata = {
  api_version: z.literal('v1'),
  generated_at: z.iso.datetime(),
}

export const KeyConnectionSchema = z.object({
  client_id: z.string().openapi({
    description: 'The app\'s OAuth client id. Most apps name themselves by the address of a document that '
      + 'describes them, so this is usually a URL on the app\'s own site.',
    example: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
  }),
}).openapi('KeyConnection', {
  description: 'An app connected to the account by signing in, as an MCP client does at `/mcp` instead of '
    + 'sending a key.',
})

/** Whether a key is a connection, and to which app. */
export const connectionField = orNull(KeyConnectionSchema).openapi({
  description: 'For a key made when someone connected an app by signing in (OAuth, at `/mcp`), the app; null '
    + 'for a key created on the keys page. A connection has no secret anyone can send: its app sends '
    + 'short-lived access tokens, which stop working the moment the connection is revoked, and its `prefix` '
    + 'names no key. Connections don\'t count toward the plan\'s key limit.',
})

const keyFields = {
  id: z.uuid().openapi({ description: 'The key\'s id. It isn\'t secret: it names the key in paths.' }),
  name: z.string().nullable().openapi({ description: 'The label given when the key was created.', example: 'Thesis pipeline' }),
  prefix: z.string().openapi({
    description: 'The key\'s first characters, to tell keys apart. The full key is shown only when it is created.',
    example: 'arc_3fK9xQ',
  }),
  created_at: z.iso.datetime(),
  revoked_at: z.iso.datetime().nullable().openapi({
    description: 'When the key was revoked. A revoked key is refused on every route.',
  }),
  connection: connectionField,
}

export const ApiKeySchema = z.object(keyFields).openapi('ApiKey')

export const NewApiKeySchema = z.object({
  ...keyFields,
  secret: z.string().openapi({
    description: 'The key. Send it as `Authorization: Bearer <key>`. It is shown only here: '
      + 'Arcosmos stores a hash of it, so a lost key can\'t be recovered, only replaced.',
    example: 'arc_3fK9xQ2mP8vL1nR7tY4wZ6bC0dE5gH9j',
  }),
}).openapi('NewApiKey')

const RouteUsageSchema = z.object({
  method: z.string().openapi({ example: 'GET' }),
  route: z.string().openapi({ description: 'The route, as the reference documents it.', example: '/objects/{identifier}' }),
  requests: z.number().int(),
  last_request_at: z.iso.datetime(),
}).openapi('RouteUsage')

export const ApiKeyUsageSchema = z.object({
  requests: z.number().int().openapi({
    description: 'Requests made with the key, whatever their status. Requests to `/api-keys` routes aren\'t counted.',
  }),
  first_request_at: z.iso.datetime().nullable(),
  last_request_at: z.iso.datetime().nullable(),
  routes: z.array(RouteUsageSchema).openapi({ description: 'Requests per route, most used first.' }),
}).openapi('ApiKeyUsage')

export const NewApiKeyResponseSchema = z.object({
  data: NewApiKeySchema,
  metadata: z.object(metadata),
}).openapi('NewApiKeyResponse')

export const ApiKeyResponseSchema = z.object({
  data: z.object({ ...keyFields, usage: ApiKeyUsageSchema }).openapi('ApiKeyWithUsage'),
  metadata: z.object(metadata),
}).openapi('ApiKeyResponse')

export const RevokedApiKeyResponseSchema = z.object({
  data: ApiKeySchema,
  metadata: z.object(metadata),
}).openapi('RevokedApiKeyResponse')

export const ApiKeysResponseSchema = z.object({
  data: z.array(ApiKeySchema),
  metadata: z.object({
    ...metadata,
    account: z.object({
      id: z.uuid(),
      name: z.string().openapi({ example: 'Ada Lovelace' }),
    }).openapi({ description: 'The account the keys belong to.' }),
    active_keys: z.number().int().openapi({
      description: 'How many of the account\'s keys are not revoked, connections left out: the keys the plan\'s '
        + 'limit counts.',
    }),
    max_active_keys: z.number().int().openapi({
      description: 'How many unrevoked keys the account may hold at once. Revoke one to create another.',
    }),
    page: PageSchema,
  }),
}).openapi('ApiKeysResponse')

export const SignInRequiredSchema = z.object({
  error: z.object({ code: z.literal('sign_in_required'), message: z.string() }),
}).openapi('SignInRequiredError', {
  description: 'The route acts for a signed-in person, and the request named none, or a session that has '
    + 'expired or signed out. Only Arcosmos\'s website, acting for someone signed in there, gets this far.',
})

export const KeyLimitReachedSchema = z.object({
  error: z.object({ code: z.literal('key_limit_reached'), message: z.string() }),
}).openapi('KeyLimitReachedError', {
  description: 'The account already holds as many unrevoked keys as it may. Revoke one first.',
})

export type ApiKey = z.infer<typeof ApiKeySchema>
export type NewApiKey = z.infer<typeof NewApiKeySchema>
export type ApiKeyUsage = z.infer<typeof ApiKeyUsageSchema>
