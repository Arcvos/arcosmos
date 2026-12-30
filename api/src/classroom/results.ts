// What a class answered, read for the dashboard. Every figure is counted from the saved
// answers when it's asked for: a class is at most a few thousand rows.
import type { Sql } from '../db.ts'
import { named } from './names.ts'
import { LIMITS, type Assignment, type CountedAnswer, type StepSummary, type Student, type StudentAnswer } from './schemas.ts'

type AssignmentRow = Omit<Assignment, 'steps' | 'closed_at' | 'created_at'> & { closed_at: Date | null; created_at: Date }
type StepRow = Omit<StepSummary, 'missed'> & { assignment_id: string }
type MissRow = { assignment_id: string; step: string; answer: string; group: string | null; count: number }

/** An account's assignments, oldest first, with how each went: all of them, or only the one with `id`. */
export async function loadAssignments(sql: Sql, accountId: string, id?: string): Promise<Assignment[]> {
  const mine = id === undefined
    ? sql`c.account_id = ${accountId}`
    : sql`c.account_id = ${accountId} and a.id = ${id}`
  const answers = sql`
    from lab_answers n
    join lab_sittings s on s.id = n.sitting_id
    join lab_assignments a on a.id = s.assignment_id
    join lab_classes c on c.id = a.class_id
    where ${mine}`
  const [assignments, steps, misses] = await Promise.all([
    sql<AssignmentRow[]>`
      select a.id, a.class_id, a.code, a.lab, a.activity, a.due_on::text as due_on, a.finish_later, a.closed_at, a.created_at,
        t.opened, t.finished, t.typical_seconds
      from lab_assignments a
      join lab_classes c on c.id = a.class_id
      cross join lateral (
        select count(*)::int as opened, count(finished_at)::int as finished,
          percentile_cont(0.5) within group (order by extract(epoch from finished_at - started_at)::float8) as typical_seconds
        from lab_sittings where assignment_id = a.id
      ) t
      where ${mine}
      order by a.created_at, a.id`,
    sql<StepRow[]>`
      select s.assignment_id, n.step, count(*)::int as answered,
        (count(*) filter (where n.first_verdict in ('correct', 'incorrect')))::int as marked,
        (count(*) filter (where n.first_verdict = 'correct'))::int as right_first,
        (count(*) filter (where n.verdict = 'correct'))::int as right_in_the_end,
        percentile_disc(0.5) within group (order by n.tries) as typical_tries
      ${answers}
      group by s.assignment_id, n.step`,
    // Wrong answers of one kind count together ("boxed the red dwarfs"); one with no kind
    // counts by what it says.
    sql<MissRow[]>`
      select distinct on (assignment_id, step) assignment_id, step, "group", answer, count
      from (
        select s.assignment_id, n.step, n.first_data->>'group' as "group",
          min(n.first_answer) as answer, count(*)::int as count
        ${answers} and n.first_verdict = 'incorrect'
        group by s.assignment_id, n.step, n.first_data->>'group',
          case when n.first_data->>'group' is null then n.first_answer end
      ) kinds
      order by assignment_id, step, count desc, answer`,
  ])
  return assignments.map((row) => ({
    ...row,
    closed_at: row.closed_at?.toISOString() ?? null,
    created_at: row.created_at.toISOString(),
    steps: steps.filter((s) => s.assignment_id === row.id).map(({ assignment_id: _, ...step }) => {
      const miss = misses.find((m) => m.assignment_id === row.id && m.step === step.step)
      return { ...step, missed: miss ? { answer: miss.answer, group: miss.group, count: miss.count } : null }
    }),
  }))
}

/**
 * An assignment's answers by step, the same answer counted once with how many gave it. Ordered
 * by how many, then by a hash of the sittings that gave it, which says nothing of who or when.
 * Each step gives at most LIMITS.listed answers of each verdict.
 */
export async function loadAnswers(sql: Sql, assignmentId: string): Promise<Record<string, CountedAnswer[]>> {
  const rows = await sql<(CountedAnswer & { step: string })[]>`
    select step, answer, verdict, data, count
    from (
      select step, answer, verdict, data, count(*)::int as count,
        row_number() over (partition by step, verdict order by count(*) desc, min(mix)) as place
      from (
        select n.step, n.first_verdict as verdict, n.first_data as data,
          case when n.first_verdict = 'recorded' then n.answer else n.first_answer end as answer,
          md5(n.sitting_id::text || n.step) as mix
        from lab_answers n
        join lab_sittings s on s.id = n.sitting_id
        where s.assignment_id = ${assignmentId}
      ) given
      group by step, answer, verdict, data
    ) counted
    where place <= ${LIMITS.listed}
    order by step, verdict, place`
  const answers: Record<string, CountedAnswer[]> = {}
  for (const { step, ...answer } of rows) (answers[step] ??= []).push(answer)
  return answers
}

type StudentRow = Omit<Student, 'started_at' | 'finished_at'> & { started_at: Date; finished_at: Date | null }

const alphabet = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

/** The students of an assignment whose names are held, by last name. One who started twice is in it twice. */
export async function loadStudents(sql: Sql, assignmentId: string): Promise<Student[]> {
  const rows = await sql<StudentRow[]>`
    select s.student_id as id, s.first_name, s.last_name, s.started_at, s.finished_at,
      count(n.step)::int as answered,
      (count(*) filter (where n.first_verdict in ('correct', 'incorrect')))::int as marked,
      (count(*) filter (where n.first_verdict = 'correct'))::int as right_first
    from lab_sittings s
    left join lab_answers n on n.sitting_id = s.id
    where s.assignment_id = ${assignmentId} and ${named(sql)}
    group by s.id
    order by s.started_at, s.id`
  return rows
    .map((row) => ({ ...row, started_at: row.started_at.toISOString(), finished_at: row.finished_at?.toISOString() ?? null }))
    .sort((a, b) => alphabet.compare(a.last_name, b.last_name) || alphabet.compare(a.first_name, b.first_name))
}

type StudentAnswerRow = StudentAnswer['last'] & {
  step: string; tries: number
  first_answer: string; first_verdict: StudentAnswer['first']['verdict']; first_data: StudentAnswer['first']['data']
}

/** What one student of an assignment answered, by step: their first answer and their latest. */
export async function loadStudentAnswers(sql: Sql, assignmentId: string, studentId: string): Promise<Record<string, StudentAnswer>> {
  const rows = await sql<StudentAnswerRow[]>`
    select n.step, n.first_answer, n.first_verdict, n.first_data, n.answer, n.verdict, n.data, n.tries
    from lab_answers n
    join lab_sittings s on s.id = n.sitting_id
    where s.assignment_id = ${assignmentId} and s.student_id = ${studentId} and ${named(sql)}`
  return Object.fromEntries(rows.map(({ step, tries, first_answer, first_verdict, first_data, ...last }) =>
    [step, { first: { answer: first_answer, verdict: first_verdict, data: first_data }, last, tries }]))
}
