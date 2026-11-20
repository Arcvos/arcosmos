// What Arcosmos's own apps tell the API about a request, beyond their key.
//
// The website and its demo apps call the API with a key of their own, marked as a
// first-party client in api_keys.client (db/migrations/0010). Many visitors share that
// key, so it sends headers that only a first-party key may use:
//
// - X-Arcosmos-Visitor: the visitor's IP address, so each visitor gets their own rate
//   limit (rate-limit.ts). An IPv6 address counts as its /64, which one household or
//   one host typically holds whole.
// - X-Arcosmos-App: which app made the call (`lookup`, `system`), recorded with the
//   request in Analytics Engine (usage.ts).
// - X-Arcosmos-Session: the visitor's session cookie, as the browser sent it to the site,
//   when the visitor is signed in. The routes that manage an account's keys act for the
//   person it names (session.ts).
//
// From any other key these headers are ignored, so nobody can pose as many visitors, or
// as a signed-in person.
import { ApiError } from './envelope.ts'

export const VISITOR_HEADER = 'x-arcosmos-visitor'
export const APP_HEADER = 'x-arcosmos-app'
export const SESSION_HEADER = 'x-arcosmos-session'

/**
 * A session cookie's value: a signed token, percent-encoded or not. No `;` or `,`, so it
 * can't carry a second cookie when the API hands it to Better Auth as a Cookie header.
 */
const SESSION_PATTERN = /^[A-Za-z0-9%._~+/=-]{1,512}$/

/** An app label: lowercase letters, digits and hyphens, starting with a letter. */
export const APP_PATTERN = /^[a-z][a-z0-9-]{0,31}$/

/** A first-party client's name, as api_keys.client stores it. */
export const CLIENT_PATTERN = /^[a-z][a-z0-9-]{0,62}$/

function badHeader(header: string, message: string) {
  return new ApiError(400, 'invalid_request', message, { target: 'header', issues: [{ path: header, message }] })
}

/** The visitor a first-party client names, or null when it names none. A malformed address is a 400. */
export function visitorHeader(value: string | undefined): string | null {
  if (value === undefined || value.trim() === '') return null
  const address = visitorAddress(value.trim())
  if (address === null) throw badHeader(VISITOR_HEADER, `${VISITOR_HEADER} must be an IPv4 or IPv6 address.`)
  return address
}

/** The app a first-party client names, or null when it names none. A malformed label is a 400. */
export function appHeader(value: string | undefined): string | null {
  if (value === undefined || value.trim() === '') return null
  if (!APP_PATTERN.test(value.trim())) {
    throw badHeader(APP_HEADER, `${APP_HEADER} must be lowercase letters, digits and hyphens, at most 32.`)
  }
  return value.trim()
}

/** The session a first-party client names, or null when it names none. A malformed value is a 400. */
export function sessionHeader(value: string | undefined): string | null {
  if (value === undefined || value.trim() === '') return null
  if (!SESSION_PATTERN.test(value.trim())) {
    throw badHeader(SESSION_HEADER, `${SESSION_HEADER} must be the session cookie's value, as the browser sent it.`)
  }
  return value.trim()
}

/**
 * An IP address as one visitor: an IPv4 address as it is, an IPv6 address as its /64
 * (`2001:db8:1:2::/64`), and an IPv4-mapped IPv6 address as the IPv4 address it maps.
 * Null when `text` is not an address.
 */
export function visitorAddress(text: string): string | null {
  if (isIPv4(text)) return text.split('.').map(Number).join('.')
  const groups = ipv6Groups(text)
  if (!groups) return null
  // ::ffff:a.b.c.d, an IPv4 client seen over IPv6.
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join('.')
  }
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(':')}::/64`
}

function isIPv4(text: string): boolean {
  const parts = text.split('.')
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)
}

/** The eight 16-bit groups of an IPv6 address, or null when `text` isn't one. */
function ipv6Groups(text: string): number[] | null {
  if (!/^[0-9A-Fa-f:.]+$/.test(text)) return null
  const halves = text.split('::')
  if (halves.length > 2) return null
  const parse = (part: string): number[] | null => {
    if (part === '') return []
    const groups: number[] = []
    const pieces = part.split(':')
    for (const [i, piece] of pieces.entries()) {
      // An embedded IPv4 address may end the address: ::ffff:192.0.2.1.
      if (i === pieces.length - 1 && piece.includes('.')) {
        if (!isIPv4(piece)) return null
        const [a, b, c, d] = piece.split('.').map(Number)
        groups.push((a << 8) | b, (c << 8) | d)
      } else if (/^[0-9A-Fa-f]{1,4}$/.test(piece)) {
        groups.push(parseInt(piece, 16))
      } else {
        return null
      }
    }
    return groups
  }
  const head = parse(halves[0])
  const tail = halves.length === 2 ? parse(halves[1]) : []
  if (!head || !tail) return null
  // An embedded IPv4 address may only come last.
  if (halves.length === 2 && halves[0].includes('.')) return null
  if (halves.length === 1) return head.length === 8 ? head : null
  const missing = 8 - head.length - tail.length
  return missing >= 1 ? [...head, ...Array(missing).fill(0), ...tail] : null
}
