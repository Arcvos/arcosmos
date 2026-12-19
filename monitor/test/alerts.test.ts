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
})
