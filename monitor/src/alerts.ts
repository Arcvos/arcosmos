// When a check's results become an email: once it has failed FAILURES_BEFORE_ALERT runs in a
// row, and once more when it passes again. Nothing in between, so an outage is two emails,
// however long it lasts.
import type { CheckResult } from './checks.ts'

/** What the monitor remembers of a check between runs (in KV). */
export interface CheckState {
  /** Failed runs in a row; 0 while it passes. */
  failures: number
  /** When the current run of failures began. */
  since?: string
  /** Whether this run of failures has been emailed, or is waiting in `unsent`. */
  alerted?: boolean
  /** Changes whose email couldn't be sent, for the next run's. */
  unsent?: Transition[]
}

export type States = Record<string, CheckState>

/** One slow or failed request is a blip; two in a row (ten minutes) is an alert. */
export const FAILURES_BEFORE_ALERT = 2

export interface Transition {
  check: string
  kind: 'failing' | 'recovered'
  /** The latest result's detail. */
  detail: string
  /** When the failures began. */
  since: string
}

/**
 * The states after this run's results, and what to email: what an earlier run couldn't send,
 * then what changed enough now. A check that didn't run this time (the freshness checks run
 * hourly) keeps its state.
 */
export function advance(previous: States, results: CheckResult[], now: Date): { states: States; transitions: Transition[] } {
  const states: States = {}
  const transitions: Transition[] = []
  for (const [check, { unsent, ...state }] of Object.entries(previous)) {
    states[check] = state
    if (unsent) transitions.push(...unsent)
  }
  for (const result of results) {
    const before = previous[result.check] ?? { failures: 0 }
    if (result.ok) {
      if (before.alerted) {
        transitions.push({ check: result.check, kind: 'recovered', detail: result.detail, since: before.since ?? now.toISOString() })
      }
      states[result.check] = { failures: 0 }
      continue
    }
    const state: CheckState = {
      failures: before.failures + 1,
      since: before.since ?? now.toISOString(),
      alerted: before.alerted ?? false,
    }
    if (!state.alerted && state.failures >= FAILURES_BEFORE_ALERT) {
      state.alerted = true
      transitions.push({ check: result.check, kind: 'failing', detail: result.detail, since: state.since! })
    }
    states[result.check] = state
  }
  return { states, transitions }
}

/** The states to save when the email of `transitions` couldn't be sent: each waits on its check. */
export function withUnsent(states: States, transitions: Transition[]): States {
  const next = { ...states }
  for (const t of transitions) {
    const state = next[t.check] ?? { failures: 0 }
    next[t.check] = { ...state, unsent: [...(state.unsent ?? []), t] }
  }
  return next
}

/** What each check looks at, for the email. */
const WHAT: Record<string, string> = {
  api: 'the API: a cone search with a key, read from PostgreSQL',
  site: 'the website: the lookup page for Sirius',
  errors: 'the API\'s 5xx answers to everyone, from the requests dataset',
  'fresh:simbad': 'SIMBAD\'s active release, refreshed monthly',
  'fresh:nasa-exoplanet-archive': 'the NASA Exoplanet Archive\'s active release, refreshed monthly',
}

/** The same for each `object:` check, which only runs while `api` passes. */
const OBJECT = 'an object read from the catalogs named, from the API. The database itself answers, so look for a '
  + 'catalog whose loaded release lacks something the deployed API reads, and ingest it again'

/** The email for a run's transitions. */
export function alertEmail(transitions: Transition[], now: Date): { subject: string; text: string } {
  const failing = transitions.filter((t) => t.kind === 'failing').map((t) => t.check)
  const recovered = transitions.filter((t) => t.kind === 'recovered').map((t) => t.check)
  const subject = 'Arcosmos: ' + [
    failing.length ? `${failing.join(', ')} failing` : '',
    recovered.length ? `${recovered.join(', ')} recovered` : '',
  ].filter(Boolean).join('; ')
  const lines = transitions.map((t) => {
    const what = t.check.startsWith('object:') ? OBJECT : WHAT[t.check] ?? t.check
    return t.kind === 'failing'
      ? `${t.check} is failing, since ${clock(t.since)}: ${t.detail}.\n  (${what})`
      : `${t.check} recovered after ${minutes(t.since, now)}: ${t.detail}.\n  (${what})`
  })
  return { subject, text: `${lines.join('\n\n')}\n\nChecked at ${clock(now.toISOString())}.\n` }
}

function clock(iso: string): string {
  return `${iso.slice(0, 16).replace('T', ' ')} UTC`
}

function minutes(since: string, now: Date): string {
  const total = Math.max(0, Math.round((now.getTime() - Date.parse(since)) / 60_000))
  return total < 120 ? `${total} minutes` : `${Math.round(total / 60)} hours`
}
