// When a check's results become an email: once it has failed FAILURES_BEFORE_ALERT runs in a
// row, and once more when it passes again. Nothing in between, so an outage is two emails,
// however long it lasts. Only what waits on a person is emailed again, weekly: overdue data, and
// SDK releases that differ. Nothing else would show that the first email was missed.
import type { CheckResult } from './checks.ts'

/** What the monitor remembers of a check between runs (in KV). */
export interface CheckState {
  /** Failed runs in a row; 0 while it passes. */
  failures: number
  /** When the current run of failures began. */
  since?: string
  /** Whether this run of failures has been emailed, or is waiting in `unsent`. */
  alerted?: boolean
  /**
   * When this run of failures was last emailed, for a check that repeats. Missing from states
   * saved before reminders were sent (2026-12-29), which are reminded of at once.
   */
  emailed?: string
  /** Changes whose email couldn't be sent, for the next run's. */
  unsent?: Transition[]
}

export type States = Record<string, CheckState>

/** One slow or failed request is a blip; two in a row (ten minutes) is an alert. */
export const FAILURES_BEFORE_ALERT = 2

/** How often a check that repeats is emailed while it goes on failing. */
export const REMIND_AFTER_DAYS = 7

/** The checks that repeat: the catalogs' freshness, and whether npm and PyPI have the same SDK. */
const repeats = (check: string) => check.startsWith('fresh:') || check === 'sdk-versions'

export interface Transition {
  check: string
  kind: 'failing' | 'reminder' | 'recovered'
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
    if (unsent) {
      transitions.push(...unsent)
      // This run's email tells of it, so a week starts again: reminders don't pile up behind one
      // that can't be sent, nor follow a late one straight away.
      if (state.alerted && repeats(check)) states[check] = { ...state, emailed: now.toISOString() }
    }
  }
  for (const result of results) {
    const before = states[result.check] ?? { failures: 0 }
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
      ...(before.emailed ? { emailed: before.emailed } : {}),
    }
    const kind = !state.alerted
      ? state.failures >= FAILURES_BEFORE_ALERT && 'failing'
      : repeats(result.check) && reminderDue(state.emailed, now) && 'reminder'
    if (kind) {
      state.alerted = true
      if (repeats(result.check)) state.emailed = now.toISOString()
      transitions.push({ check: result.check, kind, detail: result.detail, since: state.since! })
    }
    states[result.check] = state
  }
  return { states, transitions }
}

function reminderDue(emailed: string | undefined, now: Date): boolean {
  return !emailed || now.getTime() - Date.parse(emailed) >= REMIND_AFTER_DAYS * 86_400_000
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
  const reminded = transitions.filter((t) => t.kind === 'reminder').map((t) => t.check)
  const recovered = transitions.filter((t) => t.kind === 'recovered').map((t) => t.check)
  const subject = 'Arcosmos: ' + [
    failing.length ? `${failing.join(', ')} failing` : '',
    reminded.length ? `reminder, ${reminded.join(', ')} still failing` : '',
    recovered.length ? `${recovered.join(', ')} recovered` : '',
  ].filter(Boolean).join('; ')
  const lines = transitions.map((t) => {
    const what = t.check.startsWith('object:') ? OBJECT : WHAT[t.check] ?? t.check
    if (t.kind === 'reminder') {
      return `Reminder: ${t.check} is still failing, ${lasted(t.since, now)} on: ${t.detail}.\n  (${what}. `
        + `This repeats every ${REMIND_AFTER_DAYS} days until it passes.)`
    }
    return t.kind === 'failing'
      ? `${t.check} is failing, since ${clock(t.since)}: ${t.detail}.\n  (${what})`
      : `${t.check} recovered after ${lasted(t.since, now)}: ${t.detail}.\n  (${what})`
  })
  return { subject, text: `${lines.join('\n\n')}\n\nChecked at ${clock(now.toISOString())}.\n` }
}

function clock(iso: string): string {
  return `${iso.slice(0, 16).replace('T', ' ')} UTC`
}

function lasted(since: string, now: Date): string {
  const total = Math.max(0, Math.round((now.getTime() - Date.parse(since)) / 60_000))
  if (total < 120) return `${total} minutes`
  return total < 48 * 60 ? `${Math.round(total / 60)} hours` : `${Math.round(total / 1440)} days`
}
