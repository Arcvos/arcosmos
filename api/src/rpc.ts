// Types for typed API clients (Hono RPC). Nothing here runs: the frontend imports these
// through this package's "./rpc" export, which points at declarations built from this
// file (dist/types/rpc.d.ts). `pnpm dev` keeps them current; `pnpm --filter api
// build:types` builds them once.
export type { AppType } from './index.ts'
export type { DeletionPlan, DeletionPreview } from './account/schemas.ts'
export type {
  AnswerData, AssignedClass, Assignment, AssignmentResults, AssignmentStudents, Classroom, CountedAnswer, Instructor,
  InstructorStatus, LabClass, StepSummary, Student, StudentAnswer, StudentAnswers, StudentLink, Verdict,
} from './classroom/schemas.ts'
export type { BillingStatus, BillingSubscription, Interval, Offer, Offers, StripePage } from './billing/schemas.ts'
export type { FoundAnswer, FoundIn, FoundQuestion } from './survey/schemas.ts'
export type { Account, AccountUsage } from './v1/account-schemas.ts'
export type { ApiKey, ApiKeyUsage, NewApiKey } from './v1/api-keys-schemas.ts'
export type {
  Candidate, CatalogInfo, DerivedValue, Measurement, ObjectResponse, Reference, Resolution, Source, Suggestion,
  Uncertainty,
} from './v1/schemas.ts'
