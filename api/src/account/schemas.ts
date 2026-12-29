// What /account's requests and answers look like. Like billing's and the classroom's, these
// routes are the website's alone: in no OpenAPI document or SDK. The website reads their
// types over RPC.
import { z } from '@hono/zod-openapi'

export const DeletionSchema = z.object({
  /** The account's email address, typed by the person to say they mean it. */
  confirm: z.string().max(320),
}).strict()

/** A subscription that bears on deleting the account: one still running, or set to end. */
export interface DeletionPlan {
  /** Stripe's status, such as `active` or `past_due`. */
  status: string
  plan_name: string | null
  /** When it renews, or ends where it is set to. */
  until: string | null
}

/** What deleting the signed-in person's account would delete, and what stands in the way. */
export interface DeletionPreview {
  /** What the person types to confirm. */
  email: string
  /** Unrevoked keys, and apps connected to the account. */
  keys: number
  connections: number
  /** An instructor's classes, with the students whose answers go with them. */
  classes: number
  assignments: number
  students: number
  /** A subscription that will charge again, or may: the account can't be deleted until it's canceled. */
  blocked_by: DeletionPlan | null
  /** A subscription already set to end, which charges nothing more: what's left of it is given up. */
  ending: DeletionPlan | null
  /** Whether the session is recent enough. If not, the person signs in again first. */
  signed_in_recently: boolean
}
