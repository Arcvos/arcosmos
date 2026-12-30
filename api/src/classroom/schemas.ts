// What the classroom's requests and answers look like. These routes are the website's alone:
// they aren't part of /api/v1, so they're in no OpenAPI document and no SDK, and they may
// change whenever the website does. The website reads their types over RPC (AppType).
import { z } from '@hono/zod-openapi'

/** How much one account and one assignment may hold: far past real use, so storage is bounded. */
export const LIMITS = {
  classes: 100,
  /** Per class. */
  assignments: 100,
  /** Per assignment: a large lecture, with room for students who start again. */
  sittings: 2000,
  /** Per sitting. No activity has nearly as many questions. */
  answers: 40,
  /** Different answers to one question that the results give, of each verdict. */
  listed: 500,
} as const

/** Text a person types on one line. */
const line = (name: string, max: number) =>
  z.string().trim()
    .min(1, `${name} must not be blank.`)
    .max(max, `${name} must be at most ${max} characters.`)
    .regex(/^[^\u0000-\u001f\u007f]*$/, `${name} must be one line.`)

/** A lab's, an activity's or a step's id, as the website's labs name them. */
export const slug = z.string().regex(/^[a-z0-9-]{1,64}$/, 'That is not the id of a lab, an activity or a step.')

export const uuid = z.uuid({ error: 'That is not an id.' })

/** A calendar day. Not a time: it is shown to students, and nothing is refused for being late. */
const day = z.iso.date('A due date is a day, as 2027-02-12.')

/** The code in a student link, as stored: the dash it's written with is dropped. */
export const CODE_LENGTH = 8
export const code = z.string()
  .transform((text) => text.toLowerCase().replace(/[^a-z0-9]/g, ''))

export const NewClassSchema = z.strictObject({
  name: line('A class name', 80),
  section: line('A section', 80).nullish(),
  /** Students type their name to start. Off unless asked for. */
  names: z.boolean().optional(),
})

export const ClassChangesSchema = z.strictObject({
  name: line('A class name', 80).optional(),
  section: line('A section', 80).nullable().optional(),
  /** True asks for the names of students who start from then on. False also deletes those kept. */
  names: z.boolean().optional(),
})

export const NewAssignmentSchema = z.strictObject({
  lab: slug,
  activity: slug,
  due_on: day.nullish(),
  /** Students' work stays in their browser, so they can stop and carry on. Off unless asked for. */
  finish_later: z.boolean().optional(),
})

export const AssignmentChangesSchema = z.strictObject({
  due_on: day.nullable().optional(),
  /** True stops the link taking answers; false opens it again. */
  closed: z.boolean().optional(),
  finish_later: z.boolean().optional(),
})

/** What a student starts with: their name, where the class asks for one. Dropped where it doesn't. */
export const NewSittingSchema = z.strictObject({
  name: z.strictObject({ first: line('A first name', 60), last: line('A last name', 60) }).nullish(),
})

const verdict = z.enum(['correct', 'incorrect', 'revealed', 'recorded'])

/**
 * What the website keeps beside an answer so it can draw it: a number typed, a box's corners,
 * the kind of mistake. Small, and opaque here but for `group`, which answers are counted by.
 */
const data = z.record(z.string().max(40), z.json())
  .refine((value) => JSON.stringify(value).length <= 2000, 'An answer\'s data must be small.')

const answerText = z.string().max(4000, 'An answer must be at most 4,000 characters.')

export const SaveAnswerSchema = z.strictObject({
  /** The student's first answer to the question, sent each time so a lost request costs nothing. */
  first: z.strictObject({ answer: answerText, verdict, data: data.nullish() }),
  answer: answerText,
  verdict,
  data: data.nullish(),
  tries: z.int().min(1).max(1000),
  /** How many questions the activity asks. With all of them answered, the sitting is finished. */
  questions: z.int().min(1).max(LIMITS.answers),
})

export type Verdict = z.infer<typeof verdict>
export type AnswerData = z.infer<typeof data>

/** How one question of an assignment went. */
export interface StepSummary {
  step: string
  answered: number
  /** Of those answered, how many were marked right or wrong; the rest are guesses and writing. */
  marked: number
  right_first: number
  right_in_the_end: number
  typical_tries: number
  /** The commonest wrong first answer, or kind of one (`group`). */
  missed: { answer: string; group: string | null; count: number } | null
}

export interface Assignment {
  id: string
  class_id: string
  code: string
  lab: string
  activity: string
  due_on: string | null
  /** Whether a student's work stays in their browser once they close the lab. */
  finish_later: boolean
  closed_at: string | null
  created_at: string
  /** Students who started it. */
  opened: number
  /** Students who answered every question. */
  finished: number
  /** The median time from starting to the last question answered. */
  typical_seconds: number | null
  steps: StepSummary[]
}

export interface LabClass {
  id: string
  name: string
  section: string | null
  /** Whether students who start now type their name. */
  names: boolean
  /** How many students' names it holds, over all its assignments. */
  named: number
  created_at: string
  assignments: Assignment[]
}

/** The class an assignment is for. */
export type AssignedClass = Pick<LabClass, 'id' | 'name' | 'section' | 'names'>

export interface Instructor {
  /** The name students see. */
  name: string
  school: string | null
}

export interface Classroom {
  /** Null for a signed-in person who isn't an approved instructor. */
  instructor: Instructor | null
  classes: LabClass[]
}

/** Whether the signed-in person is an instructor, for the site's account menu. */
export type InstructorStatus = Pick<Classroom, 'instructor'>

/** One answer, and how many students gave it. */
export interface CountedAnswer {
  answer: string
  verdict: Verdict
  data: AnswerData | null
  count: number
}

export interface AssignmentResults {
  assignment: Assignment
  class: AssignedClass
  /**
   * Each question's answers, by step: the first one each student gave, or for writing, which
   * isn't marked, what they last saved. In no order that says who wrote which, or when.
   */
  answers: Record<string, CountedAnswer[]>
}

/** One student who typed their name, and how their work on one assignment went. */
export interface Student {
  /** For the professor's pages only. Not the sitting's id, which lets a browser add answers. */
  id: string
  first_name: string
  last_name: string
  started_at: string
  /** When every question had been answered. */
  finished_at: string | null
  answered: number
  /** Of those answered, how many were marked right or wrong. */
  marked: number
  right_first: number
}

export interface AssignmentStudents {
  assignment: Assignment
  class: AssignedClass
  /** By last name. */
  students: Student[]
}

/** One student's answer to one question. */
export interface StudentAnswer {
  first: { answer: string; verdict: Verdict; data: AnswerData | null }
  /** The latest: right where they got there in the end. */
  last: { answer: string; verdict: Verdict; data: AnswerData | null }
  tries: number
}

type Neighbor = Pick<Student, 'id' | 'first_name' | 'last_name'> | null

export interface StudentAnswers {
  assignment: Assignment
  class: AssignedClass
  student: Student
  /** By step. */
  answers: Record<string, StudentAnswer>
  /** Those either side of this one in the list. */
  previous: Neighbor
  next: Neighbor
}

/** What a student link leads to. */
export interface StudentLink {
  code: string
  lab: string
  activity: string
  due_on: string | null
  /** Whether the student's work stays in their browser once they close the lab. */
  finish_later: boolean
  closed: boolean
  /** Whether starting it takes a name. */
  names: boolean
  class: { name: string; section: string | null }
  instructor: string
}
