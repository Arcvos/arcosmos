// What a professor does: keeps classes, assigns labs to them, and reads what students answered,
// with their names where the class asks for them (names.ts).
// Every route needs a signed-in instructor, and reaches only their own account's classes:
// someone else's id is a 404, as one that doesn't exist is.
import { Hono } from 'hono'
import type { TransactionSql } from 'postgres'
import type { Sql } from '../db.ts'
import { ApiError } from '../v1/envelope.ts'
import type { V1Env } from '../v1/router.ts'
import { requireViewer } from '../v1/session.ts'
import { findInstructor, requireInstructor } from './instructors.ts'
import { named } from './names.ts'
import { loadAnswers, loadAssignments, loadStudentAnswers, loadStudents } from './results.ts'
import {
  AssignmentChangesSchema, ClassChangesSchema, CODE_LENGTH, LIMITS, NewAssignmentSchema, NewClassSchema, uuid,
  type AssignedClass, type Assignment, type AssignmentResults, type AssignmentStudents, type Classroom,
  type InstructorStatus, type LabClass, type Student, type StudentAnswers,
} from './schemas.ts'
import { body, pathParam } from './validate.ts'

/** The letters of a link's code: none that reads as another (0 and o, 1 and l and i). */
const CODE_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'

/** A new student link's code: 31^8, about 850 billion, so nobody finds one by trying. */
export function newCode(): string {
  let text = ''
  while (text.length < CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(CODE_LENGTH * 2))) {
      // 248 is 8 * 31. Bytes from 248 up are skipped, so every letter is equally likely.
      if (byte < 248 && text.length < CODE_LENGTH) text += CODE_LETTERS[byte % 31]
    }
  }
  return text
}

const noSuch = (what: 'class' | 'assignment' | 'student') => new ApiError(404, 'not_found', `There is no such ${what}.`)

const tooMany = (what: string, limit: number) =>
  new ApiError(409, 'limit_reached', `That is the most ${what} there can be (${limit}). Delete one first.`)

type ClassRow = Omit<LabClass, 'created_at' | 'assignments'> & { created_at: Date }

async function loadClasses(sql: Sql, accountId: string): Promise<LabClass[]> {
  const [classes, assignments] = await Promise.all([
    sql<ClassRow[]>`
      select c.id, c.name, c.section, c.names, c.created_at, (
        select count(*)::int from lab_sittings s join lab_assignments a on a.id = s.assignment_id
        where a.class_id = c.id and ${named(sql)}
      ) as named
      from lab_classes c
      where c.account_id = ${accountId} order by c.created_at, c.id`,
    loadAssignments(sql, accountId),
  ])
  return classes.map((row) => ({
    ...row,
    created_at: row.created_at.toISOString(),
    assignments: assignments.filter((a) => a.class_id === row.id),
  }))
}

/** One of an account's assignments, and the class it's for. A 404 for anyone else's. */
async function loadAssignment(sql: Sql, accountId: string, id: string): Promise<{ assignment: Assignment; class: AssignedClass }> {
  const [assignment] = await loadAssignments(sql, accountId, id)
  if (!assignment) throw noSuch('assignment')
  const [owner] = await sql<[AssignedClass?]>`
    select id, name, section, names from lab_classes where id = ${assignment.class_id}`
  // Deleted between the two.
  if (!owner) throw noSuch('assignment')
  return { assignment, class: owner }
}

const neighbor = (student: Student | undefined) =>
  student ? { id: student.id, first_name: student.first_name, last_name: student.last_name } : null

/** Locks the account's row, so two requests at once can't both take the last place under a limit. */
async function lockAccount(tx: TransactionSql, accountId: string) {
  await tx`select 1 from accounts where id = ${accountId} for update`
}

export const professor = new Hono<V1Env>()
  // The dashboard's first call. Anyone signed in may ask: someone who isn't an instructor
  // is told so, and the page says how to become one.
  .get('/', async (c) => {
    const { account } = await requireViewer(c)
    const sql = c.var.dbFresh()
    const instructor = await findInstructor(sql, account.id)
    const data: Classroom = { instructor, classes: instructor ? await loadClasses(sql, account.id) : [] }
    return c.json({ data })
  })

  // Whether the signed-in person is an instructor, without their classes: the site's account
  // menu asks, to offer the dashboard to instructors alone. Anyone signed in may ask.
  .get('/instructor', async (c) => {
    const { account } = await requireViewer(c)
    const data: InstructorStatus = { instructor: await findInstructor(c.var.dbFresh(), account.id) }
    return c.json({ data })
  })

  .post('/classes', body(NewClassSchema), async (c) => {
    const account = await requireInstructor(c)
    const { name, section, names } = c.req.valid('json')
    const data = await c.var.dbFresh().begin(async (tx) => {
      await lockAccount(tx, account)
      const [{ held }] = await tx<[{ held: number }]>`
        select count(*)::int as held from lab_classes where account_id = ${account}`
      if (held >= LIMITS.classes) throw tooMany('classes', LIMITS.classes)
      const [row] = await tx<[{ id: string }]>`
        insert into lab_classes (account_id, name, section, names)
        values (${account}, ${name}, ${section ?? null}, ${names ?? false})
        returning id`
      return row
    })
    return c.json({ data }, 201)
  })

  .patch('/classes/:id', body(ClassChangesSchema), async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const changes = c.req.valid('json')
    const data = await c.var.dbFresh().begin(async (tx) => {
      const [row] = await tx<[{ id: string }?]>`
        update lab_classes set
          name = coalesce(${changes.name ?? null}, name),
          section = case when ${changes.section !== undefined} then ${changes.section ?? null} else section end,
          names = coalesce(${changes.names ?? null}, names)
        where id = ${id} and account_id = ${account}
        returning id`
      if (!row) throw noSuch('class')
      // After the class, whose row a student starting reads under a lock (student.ts): one who
      // gave a name has finished starting, and is cleared here, and the next gives none.
      if (changes.names === false) {
        await tx`
          update lab_sittings s set first_name = null, last_name = null, student_id = null
          from lab_assignments a
          where a.id = s.assignment_id and a.class_id = ${id} and s.student_id is not null`
      }
      return row
    })
    return c.json({ data })
  })

  // Its assignments and everything their students answered go with it.
  .delete('/classes/:id', async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const [row] = await c.var.dbFresh()<[{ id: string }?]>`
      delete from lab_classes where id = ${id} and account_id = ${account} returning id`
    if (!row) throw noSuch('class')
    return c.json({ data: row })
  })

  .post('/classes/:id/assignments', body(NewAssignmentSchema), async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const { lab, activity, due_on, finish_later } = c.req.valid('json')
    const data = await c.var.dbFresh().begin(async (tx) => {
      await lockAccount(tx, account)
      const [owned] = await tx`select 1 from lab_classes where id = ${id} and account_id = ${account}`
      if (!owned) throw noSuch('class')
      const [{ held }] = await tx<[{ held: number }]>`
        select count(*)::int as held from lab_assignments where class_id = ${id}`
      if (held >= LIMITS.assignments) throw tooMany('assignments in one class', LIMITS.assignments)
      const [row] = await tx<[{ id: string; code: string }]>`
        insert into lab_assignments (class_id, code, lab, activity, due_on, finish_later)
        values (${id}, ${newCode()}, ${lab}, ${activity}, ${due_on ?? null}, ${finish_later ?? false})
        returning id, code`
      return row
    })
    return c.json({ data }, 201)
  })

  .get('/assignments/:id', async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const sql = c.var.dbFresh()
    const [found, answers] = await Promise.all([loadAssignment(sql, account, id), loadAnswers(sql, id)])
    const data: AssignmentResults = { ...found, answers }
    return c.json({ data })
  })

  // Names are asked for apart from the results, which a professor may be showing to the class.
  .get('/assignments/:id/students', async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const sql = c.var.dbFresh()
    const [found, students] = await Promise.all([loadAssignment(sql, account, id), loadStudents(sql, id)])
    const data: AssignmentStudents = { ...found, students }
    return c.json({ data })
  })

  .get('/assignments/:id/students/:student', async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const studentId = pathParam(c, 'student', uuid)
    const sql = c.var.dbFresh()
    const [found, students, answers] = await Promise.all([
      loadAssignment(sql, account, id), loadStudents(sql, id), loadStudentAnswers(sql, id, studentId),
    ])
    const at = students.findIndex((s) => s.id === studentId)
    if (at < 0) throw noSuch('student')
    const data: StudentAnswers = {
      ...found, student: students[at], answers, previous: neighbor(students[at - 1]), next: neighbor(students[at + 1]),
    }
    return c.json({ data })
  })

  // Their name and their answers, everywhere they are counted.
  .delete('/assignments/:id/students/:student', async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const studentId = pathParam(c, 'student', uuid)
    const [row] = await c.var.dbFresh()<[{ id: string }?]>`
      delete from lab_sittings s using lab_assignments a, lab_classes c
      where s.student_id = ${studentId} and a.id = s.assignment_id and a.id = ${id}
        and c.id = a.class_id and c.account_id = ${account}
      returning s.student_id as id`
    if (!row) throw noSuch('student')
    return c.json({ data: row })
  })

  .patch('/assignments/:id', body(AssignmentChangesSchema), async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const { due_on, closed, finish_later } = c.req.valid('json')
    const [row] = await c.var.dbFresh()<[{ id: string }?]>`
      update lab_assignments a set
        due_on = case when ${due_on !== undefined} then ${due_on ?? null}::date else a.due_on end,
        finish_later = coalesce(${finish_later ?? null}, a.finish_later),
        closed_at = case when ${closed === undefined} then a.closed_at
          when ${closed === true} then coalesce(a.closed_at, now()) end
      from lab_classes c
      where a.id = ${id} and c.id = a.class_id and c.account_id = ${account}
      returning a.id`
    if (!row) throw noSuch('assignment')
    return c.json({ data: row })
  })

  .delete('/assignments/:id', async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const [row] = await c.var.dbFresh()<[{ id: string }?]>`
      delete from lab_assignments a using lab_classes c
      where a.id = ${id} and c.id = a.class_id and c.account_id = ${account}
      returning a.id`
    if (!row) throw noSuch('assignment')
    return c.json({ data: row })
  })
