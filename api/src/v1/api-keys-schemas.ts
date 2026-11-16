// The shapes of /api/v1/api-keys: a key, its usage, and the requests made with it.
import { z } from '@hono/zod-openapi'
import { PageSchema } from './schemas.ts'

const metadata = {
  api_version: z.literal('v1'),
  generated_at: z.iso.datetime(),
}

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

export const ApiRequestSchema = z.object({
  requested_at: z.iso.datetime(),
  method: z.string().openapi({ example: 'GET' }),
  route: z.string().openapi({ description: 'The route, as the reference documents it.', example: '/objects/{identifier}' }),
  path: z.string().openapi({
    description: 'The path as requested, after `/api/v1`, with its query string. Cut at 2,000 characters.',
    example: '/objects/Vega',
  }),
  status: z.number().int().openapi({ description: 'The response\'s HTTP status.', example: 200 }),
  duration_ms: z.number().int().openapi({ description: 'How long the API took to answer, in milliseconds.' }),
}).openapi('ApiRequest')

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

export const ApiRequestsResponseSchema = z.object({
  data: z.array(ApiRequestSchema),
  metadata: z.object({ ...metadata, page: PageSchema }),
}).openapi('ApiRequestsResponse')

export type ApiKey = z.infer<typeof ApiKeySchema>
export type NewApiKey = z.infer<typeof NewApiKeySchema>
export type ApiKeyUsage = z.infer<typeof ApiKeyUsageSchema>
export type ApiRequest = z.infer<typeof ApiRequestSchema>
