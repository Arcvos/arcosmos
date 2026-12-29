// The monitor: every five minutes (the cron trigger in wrangler.jsonc) it checks production
// from outside, as a client would, records each result in the probes dataset, and emails
// when a check starts failing and when it recovers. AGENTS.md (Monitoring) says how to set
// it up.
import { advance, alertEmail, withUnsent, type States } from './alerts.ts'
import {
  FRESH_CATALOGS, KNOWN_OBJECTS, checkApi, checkErrors, checkFreshness, checkObject, checkSdkVersions, checkSite,
} from './checks.ts'

/** Secrets, set with `wrangler secret put`; wrangler's generated Env doesn't know them. */
interface Secrets {
  /** The first-party key of the client `monitor` (`pnpm ingest:prod client-key monitor`). */
  ARCOSMOS_API_KEY?: string
  /** Where alerts go: a verified destination address of the account. */
  ALERT_TO?: string
}

/** Where each check's state is kept, as one JSON object. */
const STATE_KEY = 'states'

export default {
  async scheduled(controller, env: Env & Secrets) {
    if (!env.ARCOSMOS_API_KEY || !env.ALERT_TO) {
      console.warn('monitor: not set up yet (the secrets ARCOSMOS_API_KEY and ALERT_TO); nothing checked')
      return
    }
    const now = new Date(controller.scheduledTime)
    // Catalog releases change monthly and SDK versions allow a day, so once an hour is plenty.
    const hourly = now.getUTCMinutes() < 5
    const results = await Promise.all([
      checkApi(env.API_URL, env.ARCOSMOS_API_KEY, fetch),
      checkSite(env.SITE_URL, fetch),
      checkErrors(env.ANALYTICS_SQL, now),
      ...(hourly ? FRESH_CATALOGS.map((id) => checkFreshness(env.API_URL, env.ARCOSMOS_API_KEY!, id, fetch, now)) : []),
      ...(hourly ? [checkSdkVersions(fetch, now)] : []),
    ])

    // While the API is down, so is every object: that is one problem, and `api` reports it.
    if (results.every((r) => r.check !== 'api' || r.ok)) {
      results.push(...await Promise.all(KNOWN_OBJECTS.map((o) => checkObject(env.API_URL, env.ARCOSMOS_API_KEY!, o, fetch))))
    }

    // The probes dataset (arcosmos_probes): index1 and blob1 the check, blob2 its detail,
    // double1 1 when it passed, double2 the request's milliseconds.
    for (const r of results) {
      env.PROBES.writeDataPoint({ indexes: [r.check], blobs: [r.check, r.detail.slice(0, 500)], doubles: [r.ok ? 1 : 0, r.ms ?? 0] })
      if (!r.ok) console.error(`monitor: ${r.check} failed: ${r.detail}`)
    }

    const previous = (await env.STATE.get<States>(STATE_KEY, 'json')) ?? {}
    const { states, transitions } = advance(previous, results, now)
    let next = states
    if (transitions.length) {
      const { subject, text } = alertEmail(transitions, now)
      try {
        await env.EMAIL.send({ from: { email: env.ALERT_FROM, name: 'Arcosmos monitor' }, to: env.ALERT_TO, subject, text })
      } catch (err) {
        // Kept with the states, so the next run sends it, whatever it finds by then.
        console.error('monitor: could not send the alert', err)
        next = withUnsent(states, transitions)
      }
    }
    if (JSON.stringify(next) !== JSON.stringify(previous)) await env.STATE.put(STATE_KEY, JSON.stringify(next))
  },
} satisfies ExportedHandler<Env & Secrets>
