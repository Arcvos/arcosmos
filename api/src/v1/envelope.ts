// Errors and references, shared by every /api/v1 route. Response shapes are in schemas.ts.
//
// Success: { data, metadata }. Failure: { error: { code, message, details? } }.
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Reference } from './schemas.ts'

export class ApiError extends Error {
  readonly status: ContentfulStatusCode
  readonly code: string
  readonly details?: Record<string, unknown>
  /** Response headers the error comes with, such as Retry-After. */
  readonly headers?: Record<string, string>

  constructor(
    status: ContentfulStatusCode,
    code: string,
    message: string,
    details?: Record<string, unknown>,
    headers?: Record<string, string>,
  ) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
    this.headers = headers
  }

  body() {
    return { error: { code: this.code, message: this.message, ...(this.details && { details: this.details }) } }
  }
}

export function bibcodeReference(bibcode: string | null | undefined): Reference | undefined {
  const code = bibcode?.trim()
  // A bibcode starts with its year and a journal abbreviation. JMDC writes dots for
  // publications without one ('...................', '1931...............'): those are none.
  if (!code || !/^\d{4}[^.\s]/.test(code)) return undefined
  return { bibcode: code, url: `https://ui.adsabs.harvard.edu/abs/${encodeURIComponent(code)}` }
}

const MARKS: Record<string, string> = {
  acute: '́', grave: '̀', circ: '̂', tilde: '̃',
  uml: '̈', ring: '̊', cedil: '̧', caron: '̌',
}
const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  szlig: 'ß', oslash: 'ø', Oslash: 'Ø', aelig: 'æ', AElig: 'Æ',
}

/** Decodes the HTML entities citations use ('Su&aacute;rez' -> 'Suárez'). */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : entity
    }
    if (name in NAMED) return NAMED[name]
    const accent = /^([a-z])(acute|grave|circ|tilde|uml|ring|cedil|caron)$/i.exec(name)
    return accent ? (accent[1] + MARKS[accent[2]]).normalize('NFC') : entity
  })
}

/**
 * The NASA Exoplanet Archive publishes references as HTML links:
 * '<a refstr=X href=https://ui.adsabs.harvard.edu/abs/... target=ref>Author et al. 2016</a>'.
 * Links relative to the publisher's site ('/docs/pscp_calc.html') are resolved against `base`.
 */
export function htmlLinkReference(html: string | null | undefined, base?: string): Reference | undefined {
  if (!html?.trim()) return undefined
  const url = /href=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(html)
  const label = decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
  const href = absoluteUrl(url && (url[1] ?? url[2] ?? url[3]), base)
  const bibcode = href && /\/abs\/([^/]+)/.exec(href)
  return {
    // The archive percent-encodes some bibcodes in its links ('2010A%26A...'); a bibcode
    // is plain text ('2010A&A...'), so decode it. The URL stays as it is.
    ...(bibcode && { bibcode: decodePath(bibcode[1]) }),
    ...(label && { label }),
    ...(href && { url: href }),
  }
}

function decodePath(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment // not valid percent-encoding: keep it as published
  }
}

function absoluteUrl(href: string | null, base: string | undefined): string | null {
  if (!href) return null
  try {
    const url = new URL(href, base)
    // A catalog's link becomes a link on a client's page, so never `javascript:` or the like.
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null // relative, with no base to resolve it against
  }
}
