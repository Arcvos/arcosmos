// What a student's browser does with a link: reads what it leads to, starts a sitting, and
// saves each answer. Nobody signs in. A sitting's id is random and known only to the browser
// that started it, and nothing else about the student is kept, so no route here can say who
// answered what.
import { Hono } from 'hono'
import type { Sql } from '../db.ts'
import { ApiError } from '../v1/envelope.ts'
import type { V1Env } from '../v1/router.ts'
import { CODE_LENGTH, LIMITS, SaveAnswerSchema, code, slug, uuid, type StudentLink } from './schemas.ts'
import { body, pathParam } from './validate.ts'

const closed = () => new ApiError(409, 'assignment_closed', 'This assignment has stopped taking answers.')
const noSuchLink = () => new ApiError(404, 'not_found', 'No assignment has that link.')

type LinkRow = Omit<StudentLink, 'class' | 'closed'> & { id: string; closed: boolean; class_name: string; section: string | null }

async function findLink(sql: Sql, text: string): Promise<LinkRow> {
  if (text.length !== CODE_LENGTH) throw noSuchLink()
  const [row] = await sql<[LinkRow?]>`
    select a.id, a.code, a.lab, a.activity, a.due_on::text as due_on, a.closed_at is not null as closed,
      c.name as class_name, c.section, coalesce(i.shown_name, o.name) as instructor
    from lab_assignments a
    join lab_classes c on c.id = a.class_id
    join accounts o on o.id = c.account_id
    left join instructors i on i.account_id = o.id
    where a.code = ${text}`
  if (!row) throw noSuchLink()
  return row
}

export const student = new Hono<V1Env>()
  .get('/links/:code', async (c) => {
    const { id: _, class_name, section, ...link } = await findLink(c.var.dbFresh(), pathParam(c, 'code', code))
    const data: StudentLink = { ...link, class: { name: class_name, section } }
    return c.json({ data })
  })

  .post('/links/:code/sittings', async (c) => {
    const sql = c.var.dbFresh()
    const link = await findLink(sql, pathParam(c, 'code', code))
    if (link.closed) throw closed()
    // Counted without a lock: a few past the limit, in a rush, do no harm.
    const [row] = await sql<[{ id: string }?]>`
      insert into lab_sittings (assignment_id)
      select ${link.id}
      where (select count(*) from lab_sittings where assignment_id = ${link.id}) < ${LIMITS.sittings}
      returning id`
    if (!row) throw new ApiError(409, 'limit_reached', 'This assignment has taken as many students as it can.')
    return c.json({ data: row }, 201)
  })

  // Safe to send twice, and in any order: the first answer is kept once, and the latest only
  // gives way to one with more tries.
  .put('/sittings/:id/answers/:step', body(SaveAnswerSchema), async (c) => {
    const id = pathParam(c, 'id', uuid)
    const step = pathParam(c, 'step', slug)
    const { first, answer, verdict, tries, questions } = c.req.valid('json')
    const data = await c.var.dbFresh().begin(async (tx) => {
      // Locked, so answers sent together are counted one at a time.
      const [sitting] = await tx<[{ closed: boolean }?]>`
        select a.closed_at is not null as closed
        from lab_sittings s join lab_assignments a on a.id = s.assignment_id
        where s.id = ${id}
        for update of s`
      if (!sitting) throw new ApiError(404, 'not_found', 'There is no such sitting.')
      if (sitting.closed) throw closed()
      await tx`
        insert into lab_answers (sitting_id, step, first_answer, first_verdict, first_data, answer, verdict, tries)
        values (${id}, ${step}, ${first.answer}, ${first.verdict}, ${first.data ? tx.json(first.data) : null},
          ${answer}, ${verdict}, ${tries})
        on conflict (sitting_id, step) do update set
          answer = excluded.answer, verdict = excluded.verdict, tries = excluded.tries, updated_at = now()
        where excluded.tries > lab_answers.tries`
      const [{ answered }] = await tx<[{ answered: number }]>`
        select count(*)::int as answered from lab_answers where sitting_id = ${id}`
      // Thrown inside the transaction, so the answer past the limit isn't kept.
      if (answered > LIMITS.answers) throw new ApiError(409, 'limit_reached', 'This sitting has answered enough questions.')
      const finished = answered >= questions
      if (finished) await tx`update lab_sittings set finished_at = now() where id = ${id} and finished_at is null`
      return { answered, finished }
    })
    return c.json({ data })
  })
