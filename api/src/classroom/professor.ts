// What a professor does: keeps classes, assigns labs to them, and reads what students answered.
// Every route needs a signed-in instructor, and reaches only their own account's classes:
// someone else's id is a 404, as one that doesn't exist is.
import { Hono } from 'hono'
import type { TransactionSql } from 'postgres'
import type { Sql } from '../db.ts'
import { ApiError } from '../v1/envelope.ts'
import type { V1Env } from '../v1/router.ts'
import { requireViewer } from '../v1/session.ts'
import { findInstructor, requireInstructor } from './instructors.ts'
import { loadAnswers, loadAssignments } from './results.ts'
import {
  AssignmentChangesSchema, ClassChangesSchema, CODE_LENGTH, LIMITS, NewAssignmentSchema, NewClassSchema, uuid,
  type AssignmentResults, type Classroom, type LabClass,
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

const noSuch = (what: 'class' | 'assignment') => new ApiError(404, 'not_found', `There is no such ${what}.`)

const tooMany = (what: string, limit: number) =>
  new ApiError(409, 'limit_reached', `That is the most ${what} there can be (${limit}). Delete one first.`)

type ClassRow = { id: string; name: string; section: string | null; created_at: Date }

async function loadClasses(sql: Sql, accountId: string): Promise<LabClass[]> {
  const [classes, assignments] = await Promise.all([
    sql<ClassRow[]>`
      select id, name, section, created_at from lab_classes
      where account_id = ${accountId} order by created_at, id`,
    loadAssignments(sql, accountId),
  ])
  return classes.map((row) => ({
    ...row,
    created_at: row.created_at.toISOString(),
    assignments: assignments.filter((a) => a.class_id === row.id),
  }))
}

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

  .post('/classes', body(NewClassSchema), async (c) => {
    const account = await requireInstructor(c)
    const { name, section } = c.req.valid('json')
    const data = await c.var.dbFresh().begin(async (tx) => {
      await lockAccount(tx, account)
      const [{ held }] = await tx<[{ held: number }]>`
        select count(*)::int as held from lab_classes where account_id = ${account}`
      if (held >= LIMITS.classes) throw tooMany('classes', LIMITS.classes)
      const [row] = await tx<[{ id: string }]>`
        insert into lab_classes (account_id, name, section) values (${account}, ${name}, ${section ?? null})
        returning id`
      return row
    })
    return c.json({ data }, 201)
  })

  .patch('/classes/:id', body(ClassChangesSchema), async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const changes = c.req.valid('json')
    const sql = c.var.dbFresh()
    const [row] = await sql<[{ id: string }?]>`
      update lab_classes set
        name = coalesce(${changes.name ?? null}, name),
        section = case when ${changes.section !== undefined} then ${changes.section ?? null} else section end
      where id = ${id} and account_id = ${account}
      returning id`
    if (!row) throw noSuch('class')
    return c.json({ data: row })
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
    const { lab, activity, due_on } = c.req.valid('json')
    const data = await c.var.dbFresh().begin(async (tx) => {
      await lockAccount(tx, account)
      const [owned] = await tx`select 1 from lab_classes where id = ${id} and account_id = ${account}`
      if (!owned) throw noSuch('class')
      const [{ held }] = await tx<[{ held: number }]>`
        select count(*)::int as held from lab_assignments where class_id = ${id}`
      if (held >= LIMITS.assignments) throw tooMany('assignments in one class', LIMITS.assignments)
      const [row] = await tx<[{ id: string; code: string }]>`
        insert into lab_assignments (class_id, code, lab, activity, due_on)
        values (${id}, ${newCode()}, ${lab}, ${activity}, ${due_on ?? null})
        returning id, code`
      return row
    })
    return c.json({ data }, 201)
  })

  .get('/assignments/:id', async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const sql = c.var.dbFresh()
    const [[assignment], answers] = await Promise.all([loadAssignments(sql, account, id), loadAnswers(sql, id)])
    if (!assignment) throw noSuch('assignment')
    const [owner] = await sql<[{ id: string; name: string; section: string | null }]>`
      select id, name, section from lab_classes where id = ${assignment.class_id}`
    const data: AssignmentResults = { assignment, class: owner, answers }
    return c.json({ data })
  })

  .patch('/assignments/:id', body(AssignmentChangesSchema), async (c) => {
    const account = await requireInstructor(c)
    const id = pathParam(c, 'id', uuid)
    const { due_on, closed } = c.req.valid('json')
    const [row] = await c.var.dbFresh()<[{ id: string }?]>`
      update lab_assignments a set
        due_on = case when ${due_on !== undefined} then ${due_on ?? null}::date else a.due_on end,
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
