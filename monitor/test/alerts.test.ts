import { describe, expect, it } from 'vitest'
import { FAILURES_BEFORE_ALERT, advance, alertEmail, withUnsent, type States } from '../src/alerts.ts'
import type { CheckResult } from '../src/checks.ts'

const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 12, minute))
const fail = (check: string, detail = 'HTTP 503 unavailable'): CheckResult => ({ check, ok: false, detail })
const pass = (check: string): CheckResult => ({ check, ok: true, detail: 'HTTP 200' })

/** Runs the results through advance in turn, every five minutes, and collects the transitions. */
function run(...rounds: CheckResult[][]) {
  let states: States = {}
  const all = rounds.map((results, i) => {
    const next = advance(states, results, at(i * 5))
    states = next.states
    return next.transitions
  })
  return { states, transitions: all }
}

describe('advance', () => {
  it('alerts once a check has failed twice in a row, from when it first failed', () => {
    expect(FAILURES_BEFORE_ALERT).toBe(2)
    const { transitions } = run([fail('api')], [fail('api')], [fail('api')])
    expect(transitions[0]).toEqual([])
    expect(transitions[1]).toEqual([{ check: 'api', kind: 'failing', detail: 'HTTP 503 unavailable', since: at(0).toISOString() }])
    // Still failing: no second email.
    expect(transitions[2]).toEqual([])
  })

  it('ignores a single failure', () => {
    const { transitions, states } = run([fail('site')], [pass('site')])
    expect(transitions.flat()).toEqual([])
    expect(states.site).toEqual({ failures: 0 })
  })

  it('says when an alerted check recovers, and starts over', () => {
    const { transitions, states } = run([fail('api')], [fail('api')], [pass('api')])
    expect(transitions[2]).toEqual([{ check: 'api', kind: 'recovered', detail: 'HTTP 200', since: at(0).toISOString() }])
    expect(states.api).toEqual({ failures: 0 })
  })

  it('keeps the state of a check that didn\'t run this time', () => {
    const { states } = run([fail('fresh:simbad'), pass('api')], [pass('api')])
    expect(states['fresh:simbad']).toMatchObject({ failures: 1 })
  })
})

describe('reminders', () => {
  const fresh = 'fresh:simbad'
  const hour = (h: number) => new Date(Date.UTC(2026, 11, 1, h))
  const WEEK = 7 * 24

  /** The check failing every hour from `states`, for so many hours: the hour and kind of each email. */
  function hourly(check: string, states: States, from: number, hours: number, mail = (_h: number) => true) {
    const emails: string[] = []
    for (let h = from; h < from + hours; h += 1) {
      const next = advance(states, [fail(check)], hour(h))
      const sent = next.transitions.length > 0 && mail(h)
      states = next.transitions.length > 0 && !sent ? withUnsent(next.states, next.transitions) : next.states
      if (sent) emails.push(...next.transitions.map((t) => `${h} ${t.kind}`))
    }
    return { emails, states }
  }

  it('repeat an overdue catalog\'s alert weekly, and end when it passes', () => {
    const { emails, states } = hourly(fresh, {}, 0, 2 * WEEK + 2)
    expect(emails).toEqual(['1 failing', `${WEEK + 1} reminder`, `${2 * WEEK + 1} reminder`])
    const recovered = advance(states, [pass(fresh)], hour(2 * WEEK + 2))
    expect(recovered.transitions.map((t) => t.kind)).toEqual(['recovered'])
    expect(recovered.states[fresh]).toEqual({ failures: 0 })
  })

  it('are sent while npm and PyPI differ, too', () => {
    expect(hourly('sdk-versions', {}, 0, WEEK + 2).emails).toEqual(['1 failing', `${WEEK + 1} reminder`])
  })

  it('are sent for no other check', () => {
    for (const check of ['api', 'site', 'errors', 'object:Mars']) {
      expect(hourly(check, {}, 0, 3 * WEEK).emails).toEqual(['1 failing'])
    }
  })

  it('go once, at the next run, to a state alerted before there were reminders', () => {
    const saved: States = { [fresh]: { failures: 200, since: hour(0).toISOString(), alerted: true } }
    expect(hourly(fresh, saved, 200, WEEK + 1).emails).toEqual(['200 reminder', `${200 + WEEK} reminder`])
    // The same, its first email still waiting: that goes, and the week starts from it.
    const waiting = withUnsent(saved, [{ check: fresh, kind: 'failing', detail: '', since: hour(0).toISOString() }])
    expect(hourly(fresh, waiting, 200, WEEK + 1).emails).toEqual(['200 failing', `${200 + WEEK} reminder`])
  })

  it('don\'t pile up while mail is down for weeks, and count from the one that went', () => {
    const down = (h: number) => h < 10 || h >= 5 * WEEK
    expect(hourly(fresh, {}, 0, 6 * WEEK + 1, down).emails)
      .toEqual(['1 failing', `${5 * WEEK} reminder`, `${6 * WEEK} reminder`])
  })
})

describe('withUnsent', () => {
  it('gives a change whose email failed to the next run, once, whatever the check does since', () => {
    const { states, transitions } = run([fail('api')], [fail('api')])
    const saved = withUnsent(states, transitions[1]!)
    const recovered = advance(saved, [pass('api')], at(10))
    expect(recovered.transitions.map((t) => t.kind)).toEqual(['failing', 'recovered'])
    expect(recovered.states.api).toEqual({ failures: 0 })
    // Still down: the outage's one email, late.
    const still = advance(saved, [fail('api')], at(10))
    expect(still.transitions).toEqual(transitions[1])
    expect(advance(still.states, [fail('api')], at(15)).transitions).toEqual([])
  })

  it('keeps every change while emails go on failing, in order, for a check that didn\'t run too', () => {
    const { states, transitions } = run([fail('fresh:simbad')], [fail('fresh:simbad')])
    let saved = withUnsent(states, transitions[1]!)
    const next = advance(saved, [fail('api')], at(10))
    saved = withUnsent(next.states, next.transitions)
    const last = advance(saved, [pass('fresh:simbad')], at(15))
    expect(last.transitions.map((t) => `${t.check} ${t.kind}`)).toEqual(['fresh:simbad failing', 'fresh:simbad recovered'])
  })
})

describe('alertEmail', () => {
  it('names what is failing and what recovered, with when and why', () => {
    const { subject, text } = alertEmail([
      { check: 'api', kind: 'failing', detail: 'HTTP 503 unavailable', since: at(0).toISOString() },
      { check: 'site', kind: 'recovered', detail: 'HTTP 200', since: at(0).toISOString() },
    ], at(35))
    expect(subject).toBe('Arcosmos: api failing; site recovered')
    expect(text).toContain('api is failing, since 2026-12-01 12:00 UTC: HTTP 503 unavailable.')
    expect(text).toContain('site recovered after 35 minutes: HTTP 200.')
  })

  it('reads as a reminder when it is one, with how overdue the data is', () => {
    const detail = 'release 2026-10-14 is 59 days old, 21 over the limit of 38'
    const since = new Date(at(0).getTime() - 21 * 86_400_000).toISOString()
    const { subject, text } = alertEmail([{ check: 'fresh:simbad', kind: 'reminder', detail, since }], at(0))
    expect(subject).toBe('Arcosmos: reminder, fresh:simbad still failing')
    expect(text).toContain(`Reminder: fresh:simbad is still failing, 21 days on: ${detail}.`)
    expect(text).toContain('This repeats every 7 days until it passes.')
  })
})
