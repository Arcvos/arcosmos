// /classroom: professors' classes, the labs they assign, and what students answer. The
// dashboard's API, for Arcosmos's own website and nothing else.
//
// It sits beside /api/v1 rather than in it. v1 is the astronomy API: public, documented,
// turned into SDKs, and fixed until a v2. This is one website's back end, which changes when
// the website does. It shares v1's keys, sessions, rate limits and error shape, and nothing
// is cached: an answer shows on the dashboard as soon as it's saved.
import { Hono } from 'hono'
import { answerError } from '../v1/errors.ts'
import { requestDatabases } from '../v1/databases.ts'
import { ApiError } from '../v1/envelope.ts'
import { authenticate } from '../v1/keys.ts'
import { rateLimit } from '../v1/rate-limit.ts'
import type { V1Env } from '../v1/router.ts'
import { professor } from './professor.ts'
import { student } from './student.ts'

/** Where the root app mounts it. */
export const CLASSROOM_BASE = '/classroom'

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
// Per visitor, as the site's other requests are: high enough for a class behind one address.
router.use('*', rateLimit)
router.onError(answerError)

/** The routes, whose types the website's RPC client sees (AppType). */
export const classroom = router.route('/', professor).route('/', student)
