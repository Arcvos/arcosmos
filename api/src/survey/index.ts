// /survey: how people found Arcosmos, asked by Arcosmos's website alone.
//
// One optional question, once per account, when it makes its first key. The website asks here
// after the key is made and shown, so neither the question nor a failure of it can get in the
// way of making one. POST /api/v1/api-keys knows nothing of it.
import { Hono } from 'hono'
import { body } from '../classroom/validate.ts'
import { answerError } from '../v1/errors.ts'
import { requestDatabases } from '../v1/databases.ts'
import { ApiError } from '../v1/envelope.ts'
import { authenticate } from '../v1/keys.ts'
import { rateLimit } from '../v1/rate-limit.ts'
import type { V1Env } from '../v1/router.ts'
import { requireViewer } from '../v1/session.ts'
import { FoundAnswerSchema, type FoundQuestion } from './schemas.ts'

/** Where the root app mounts it. */
export const SURVEY_BASE = '/survey'

const router = new Hono<V1Env>()

router.use('*', async (c, next) => {
  const databases = requestDatabases(c.env)
  c.set('db', databases.db)
  c.set('dbFresh', databases.dbFresh)
  c.set('apiKey', null)
  try {
    await next()
  } finally {
    if (databases.opened()) c.executionCtx.waitUntil(databases.close())
  }
})
router.use('*', authenticate)
router.use('*', async (c, next) => {
  if (!c.var.apiKey?.client) throw new ApiError(403, 'forbidden', 'Only Arcosmos\'s website may call this route.')
  await next()
})
router.use('*', rateLimit)
router.onError(answerError)

/** The routes, whose types the website's RPC client sees (AppType). */
export const survey = router
  // Asked right after a key is made: whether it's the account's first, with no answer or skip
  // so far. Revoked keys count, since revoking doesn't make the next one the first. Apps the
  // person connected (oauth_client_id) don't: they are made on another page.
  .get('/found', async (c) => {
    const { account } = await requireViewer(c)
    const [{ ask }] = await c.var.dbFresh()<[{ ask: boolean }]>`
      select (select count(*) from api_keys where account_id = ${account.id} and oauth_client_id is null) = 1
         and not exists (select from account_found_arcosmos where account_id = ${account.id}) as ask`
    const data: FoundQuestion = { ask }
    return c.json({ data })
  })

  // An answer, or a skip. The first one stands, so sending it twice does nothing more.
  .post('/found', body(FoundAnswerSchema), async (c) => {
    const { account } = await requireViewer(c)
    const { source, detail } = c.req.valid('json')
    await c.var.dbFresh()`
      insert into account_found_arcosmos (account_id, source, detail)
      values (${account.id}, ${source}, ${detail || null})
      on conflict (account_id) do nothing`
    const data: FoundQuestion = { ask: false }
    return c.json({ data }, 201)
  })
