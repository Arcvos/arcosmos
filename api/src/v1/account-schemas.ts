// The shape of GET /api/v1/account: the account, its plan and quota, its keys, and what they
// were used for.
import { z } from '@hono/zod-openapi'
import { connectionField } from './api-keys-schemas.ts'
import { openEnum } from './open-enums.ts'

const RequestCount = z.number().int()

const DayUsageSchema = z.object({
  date: z.iso.date().openapi({ description: 'A day in UTC.', example: '2026-11-18' }),
  requests: RequestCount,
}).openapi('DayUsage')

const AccountRouteUsageSchema = z.object({
  method: z.string().openapi({ example: 'GET' }),
  route: z.string().openapi({ description: 'The route, as the reference documents it.', example: '/objects/{identifier}' }),
  requests: RequestCount,
}).openapi('AccountRouteUsage')

const KeyUsageSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable().openapi({ example: 'Thesis pipeline' }),
  prefix: z.string().openapi({ example: 'arc_3fK9xQ' }),
  revoked_at: z.iso.datetime().nullable(),
  connection: connectionField,
  requests: RequestCount,
  last_request_at: z.iso.datetime().nullable().openapi({ description: 'The key\'s last request in the period.' }),
}).openapi('AccountKeyUsage')

export const AccountUsageSchema = z.object({
  from: z.iso.datetime().openapi({ description: 'The start of the period: midnight UTC, `days` - 1 days before today.' }),
  to: z.iso.datetime().openapi({ description: 'The end of the period: when the response was made.' }),
  days: z.number().int().openapi({ description: 'How many days, today included, the period covers.', example: 30 }),
  requests: RequestCount.openapi({ description: 'Requests made with the account\'s keys in the period, whatever their status.' }),
  by_status: z.object({
    success: RequestCount.openapi({ description: 'Answered with a 2xx or 3xx status.' }),
    client_error: RequestCount.openapi({ description: 'Answered with a 4xx status, such as a 400, 404 or 429.' }),
    server_error: RequestCount.openapi({ description: 'Answered with a 5xx status.' }),
  }),
  by_day: z.array(DayUsageSchema).openapi({ description: 'Every day of the period, oldest first, including days with none.' }),
  by_route: z.array(AccountRouteUsageSchema).openapi({ description: 'Requests per route, most used first.' }),
  by_key: z.array(KeyUsageSchema).openapi({
    description: 'Requests per key, most used first: every unrevoked key, and every revoked key used in the period.',
  }),
}).openapi('AccountUsage')

export const PlanSchema = z.object({
  id: z.string().openapi({ example: 'free' }),
  name: z.string().openapi({ example: 'Free' }),
  monthly_requests: z.number().int().openapi({ description: 'Requests the account\'s keys may make a month, together.' }),
  max_active_keys: z.number().int().openapi({ description: 'How many unrevoked keys the account may hold at once.' }),
  rate_limit: z.object({
    requests: z.number().int().openapi({ example: 10 }),
    seconds: z.number().int().openapi({ example: 10 }),
  }).openapi({ description: 'The burst limit the account\'s keys share: about `requests` every `seconds`.' }),
}).openapi('Plan')

export const QuotaSchema = z.object({
  period_start: z.iso.date().openapi({ description: 'The month\'s first day, in UTC.', example: '2026-11-01' }),
  resets_at: z.iso.datetime().openapi({ description: 'When the next month starts, in UTC.' }),
  limit: z.number().int().openapi({ description: 'The plan\'s monthly requests.' }),
  used: z.number().int().openapi({ description: 'Requests counted this month. It can pass `limit` by what was in flight.' }),
  remaining: z.number().int().openapi({ description: 'Requests left this month, never below 0.' }),
}).openapi('Quota')

export const AccountResponseSchema = z.object({
  data: z.object({
    id: z.uuid(),
    name: z.string().openapi({ example: 'Ada Lovelace' }),
    created_at: z.iso.datetime(),
    role: openEnum(['owner', 'member']).nullable().openapi({
      description: 'The signed-in person\'s role in the account; null when the request is made with one of its keys.',
    }),
    plan: PlanSchema,
    quota: QuotaSchema,
    keys: z.object({
      active: z.number().int().openapi({ description: 'Keys that aren\'t revoked, connections left out.' }),
      max_active: z.number().int().openapi({ description: 'How many unrevoked keys the account may hold at once.' }),
    }),
    usage: AccountUsageSchema,
  }).openapi('Account'),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
  }),
}).openapi('AccountResponse')

export type AccountUsage = z.infer<typeof AccountUsageSchema>
export type Account = z.infer<typeof AccountResponseSchema>['data']
