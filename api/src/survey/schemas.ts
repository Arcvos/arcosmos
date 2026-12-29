// What /survey's requests and answers look like. Like billing's and the classroom's, these
// routes are the website's alone: in no OpenAPI document or SDK. The website reads their types
// over RPC.
import { z } from '@hono/zod-openapi'

/**
 * Where someone may have found Arcosmos. Choices rather than free text, so the answers can be
 * counted and one tap gives one; `other` has a line to type. The site's labels for them are in
 * FoundQuestion.tsx, and the report prints them as written here. Add to the list freely, but
 * never give an id another meaning: the answers stored under it keep it.
 */
export const FOUND_IN = [
  'youtube', 'hacker_news', 'reddit', 'search_engine', 'ai_assistant', 'code_directory', 'someone_told_me', 'other',
] as const

export const DETAIL_MAX = 200

export const FoundAnswerSchema = z.object({
  /** Null skips the question. */
  source: z.enum(FOUND_IN).nullable(),
  /** Only for `other`. Blank counts as none. */
  detail: z.string().trim().max(DETAIL_MAX, `Keep it under ${DETAIL_MAX} characters.`)
    // The report prints it in a terminal, where control characters are commands.
    .regex(/^\P{Cc}*$/u, 'That holds characters that can\'t be stored.')
    .optional(),
}).strict().refine((a) => !a.detail || a.source === 'other', {
  path: ['detail'], message: 'Only "other" takes a detail.',
})

export type FoundIn = (typeof FOUND_IN)[number]
export type FoundAnswer = z.input<typeof FoundAnswerSchema>

export interface FoundQuestion {
  /** Whether to ask the account's owner how they found Arcosmos. */
  ask: boolean
}
