// The classroom, end to end: a professor makes a class and assigns a lab, students answer
// through its link, and the results say what they answered.
import { createScheduledController } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { scheduled } from '../../src/classroom/names.ts'
import type {
  AssignmentResults, AssignmentStudents, Classroom, InstructorStatus, StudentAnswers, StudentLink,
} from '../../src/classroom/schemas.ts'
import { CLIENT_KEY } from '../fixture-keys.ts'
import { api, closeDatabase, database, describeWithDatabase, withKey, type ApiResponse } from '../helpers.ts'
import { asSignedIn, deleteTestUsers, signIn, type TestSession } from '../sessions.ts'

const init = (method: string, body?: unknown): RequestInit => body === undefined
  ? { method }
  : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }

const as = (who: TestSession, path: string, request: RequestInit = {}) => api(`/classroom${path}`, asSignedIn(who, request))
/** A student's browser, through the website: its key and no session. */
const student = (path: string, request: RequestInit = {}) => api(`/classroom${path}`, withKey(CLIENT_KEY, request))

/** A signed-in person an administrator has approved, as `pnpm ingest instructor` does. */
async function instructor(name: string, shownName: string | null = null): Promise<TestSession> {
  const session = await signIn(name)
  await as(session, '') // makes their account
  await database()`
    insert into instructors (account_id, shown_name, school)
    select id, ${shownName}, 'Test University' from accounts where personal_user_id = ${session.userId}`
  return session
}

const made = ({ status, body }: ApiResponse) => {
  expect(status, JSON.stringify(body?.error)).toBe(201)
  return body.data
}

const answer = (text: string, verdict: string, data: object | null = null) => ({ answer: text, verdict, data })

async function save(sitting: string, step: string, first: ReturnType<typeof answer>, latest = first, tries = 1, questions = 3) {
  return student(`/sittings/${sitting}/answers/${step}`,
    init('PUT', { first, ...latest, tries, questions }))
}

describeWithDatabase('the classroom', () => {
  let marsh: TestSession
  let classId: string
  let assignment: { id: string; code: string }

  beforeAll(async () => {
    marsh = await instructor('emarsh', 'Professor Marsh')
    classId = made(await as(marsh, '/classes', init('POST', { name: 'Stars and Galaxies', section: 'ASTR 102, Section 1' }))).id
    assignment = made(await as(marsh, `/classes/${classId}/assignments`,
      init('POST', { lab: 'hr', activity: 'census', due_on: '2027-02-12' })))
  })
  afterAll(async () => {
    await deleteTestUsers()
    await closeDatabase()
  })

  const overview = async (who = marsh): Promise<Classroom> => (await as(who, '')).body.data
  const results = async (id = assignment.id): Promise<AssignmentResults> => (await as(marsh, `/assignments/${id}`)).body.data
  const sit = async (code = assignment.code): Promise<string> => made(await student(`/links/${code}/sittings`, init('POST'))).id

  it('tells someone signed in who isn\'t an instructor, and lets them do nothing', async () => {
    const someone = await signIn('A Student')
    expect(await overview(someone)).toEqual({ instructor: null, classes: [] })
    const { status, body } = await as(someone, '/classes', init('POST', { name: 'Mine' }))
    expect([status, body.error.code]).toEqual([403, 'instructor_required'])
  })

  it('says whether someone signed in is an instructor, for the site\'s account menu', async () => {
    const instructorOf = async (who: TestSession): Promise<InstructorStatus> => (await as(who, '/instructor')).body.data
    expect(await instructorOf(await signIn('Another Student'))).toEqual({ instructor: null })
    expect(await instructorOf(marsh)).toEqual({ instructor: { name: 'Professor Marsh', school: 'Test University' } })
  })

  it('gives an instructor their classes and what is assigned', async () => {
    const data = await overview()
    expect(data.instructor).toEqual({ name: 'Professor Marsh', school: 'Test University' })
    expect(data.classes.map((c) => [c.name, c.section])).toEqual([['Stars and Galaxies', 'ASTR 102, Section 1']])
    expect(data.classes[0]).toMatchObject({ names: false, named: 0 })
    expect(data.classes[0].assignments[0]).toMatchObject({
      id: assignment.id, code: assignment.code, lab: 'hr', activity: 'census', due_on: '2027-02-12',
      finish_later: false, closed_at: null, opened: 0, finished: 0, typical_seconds: null, steps: [],
    })
  })

  it('leads a student from the link to what it assigns, however the code is typed', async () => {
    const typed = `${assignment.code.slice(0, 4)}-${assignment.code.slice(4)}`.toUpperCase()
    const { status, body } = await student(`/links/${typed}`)
    expect(status).toBe(200)
    expect(body.data satisfies StudentLink).toEqual({
      code: assignment.code, lab: 'hr', activity: 'census', due_on: '2027-02-12', finish_later: false, closed: false, names: false,
      class: { name: 'Stars and Galaxies', section: 'ASTR 102, Section 1' }, instructor: 'Professor Marsh',
    })
    for (const wrong of ['aaaaaaaa', 'short', 'k7qm-r2xd-and-more']) {
      expect((await student(`/links/${wrong}`)).status).toBe(404)
    }
  })

  it('counts what a class answered: first answers, last answers, and the commonest mistake', async () => {
    const one = made(await as(marsh, `/classes/${classId}/assignments`, init('POST', { lab: 'hr', activity: 'sizes' })))
    const students = [await sit(one.code), await sit(one.code), await sit(one.code), await sit(one.code)]
    const [a, b, c] = students
    const red = { group: 'red', box: [3, 5, 10, 14] }
    // Two boxed the red dwarfs in different places, one boxed both; one was right at once.
    await save(a, 'select-wd', answer('A box around 900 stars', 'incorrect', red))
    await save(b, 'select-wd', answer('A box around 700 stars', 'incorrect', { ...red, box: [3.2, 5, 10, 14] }))
    await save(c, 'select-wd', answer('A box around 5,000 stars', 'incorrect', { group: 'both' }))
    await save(students[3], 'select-wd', answer('A box around 800 stars', 'correct'))
    await save(a, 'select-wd', answer('A box around 900 stars', 'incorrect', red), answer('A box around 810 stars', 'correct'), 2)
    await save(a, 'guess', answer('52 percent', 'revealed', { value: 52, actual: 94.2 }))
    await save(b, 'guess', answer('52 percent', 'revealed', { value: 52, actual: 94.2 }))
    const done = await save(a, 'why', answer('A first draft.', 'recorded'))
    expect(done.body.data).toEqual({ answered: 3, finished: true })
    await save(a, 'why', answer('A first draft.', 'recorded'), answer('A better one.', 'recorded'), 2)

    const { assignment: after, answers, class: owner } = await results(one.id)
    expect(owner).toEqual({ id: classId, name: 'Stars and Galaxies', section: 'ASTR 102, Section 1', names: false })
    expect([after.opened, after.finished]).toEqual([4, 1])
    expect(after.typical_seconds).toBeGreaterThanOrEqual(0)
    const of = Object.fromEntries(after.steps.map((s) => [s.step, s]))
    expect(of['select-wd']).toEqual({
      step: 'select-wd', answered: 4, marked: 4, right_first: 1, right_in_the_end: 2, typical_tries: 1,
      missed: { answer: 'A box around 700 stars', group: 'red', count: 2 },
    })
    expect(of.guess).toMatchObject({ answered: 2, marked: 0, missed: null })
    // A guess given twice is one answer with a count. Writing shows as last saved.
    expect(answers.guess).toEqual([{ ...answer('52 percent', 'revealed', { value: 52, actual: 94.2 }), count: 2 }])
    expect(answers.why).toEqual([{ ...answer('A better one.', 'recorded'), count: 1 }])
    expect(answers['select-wd'].map((x) => x.data?.group ?? null).sort()).toEqual(['both', 'red', 'red', null].sort())
  })

  it('keeps the first answer and the latest, whatever order they arrive in', async () => {
    const sitting = await sit()
    const first = answer('Lower left', 'incorrect')
    // The request with the first answer was lost: the second carries it.
    await save(sitting, 'axes', first, answer('Upper left', 'correct'), 3)
    // An older one arrives late, and changes nothing.
    await save(sitting, 'axes', first, answer('Upper right', 'incorrect'), 2)
    const [row] = await database()`
      select first_answer, first_verdict, answer, verdict, tries from lab_answers where sitting_id = ${sitting}`
    expect(row).toEqual({
      first_answer: 'Lower left', first_verdict: 'incorrect', answer: 'Upper left', verdict: 'correct', tries: 3,
    })
  })

  it('finishes a sitting once, however many answers arrive together', async () => {
    const sitting = await sit()
    const sent = await Promise.all(['axes', 'near', 'eye'].map((step) => save(sitting, step, answer('An answer', 'recorded'))))
    expect(sent.map((r) => r.status)).toEqual([200, 200, 200])
    expect(sent.filter((r) => r.body.data.finished)).toHaveLength(1)
  })

  it('stops taking answers when closed, and takes them again when opened', async () => {
    const sitting = await sit()
    await as(marsh, `/assignments/${assignment.id}`, init('PATCH', { closed: true }))
    expect((await student(`/links/${assignment.code}`)).body.data.closed).toBe(true)
    const start = await student(`/links/${assignment.code}/sittings`, init('POST'))
    expect([start.status, start.body.error.code]).toEqual([409, 'assignment_closed'])
    const late = await save(sitting, 'axes', answer('Upper left', 'correct'))
    expect([late.status, late.body.error.code]).toEqual([409, 'assignment_closed'])
    await as(marsh, `/assignments/${assignment.id}`, init('PATCH', { closed: false }))
    expect((await save(sitting, 'axes', answer('Upper left', 'correct'))).status).toBe(200)
  })

  it('changes only what it\'s told to', async () => {
    await as(marsh, `/assignments/${assignment.id}`, init('PATCH', { due_on: null }))
    expect((await results()).assignment.due_on).toBeNull()
    await as(marsh, `/assignments/${assignment.id}`, init('PATCH', { due_on: '2027-03-01' }))
    await as(marsh, `/assignments/${assignment.id}`, init('PATCH', { closed: false }))
    expect((await results()).assignment.due_on).toBe('2027-03-01')
    await as(marsh, `/classes/${classId}`, init('PATCH', { name: 'Stars' }))
    expect((await results()).class).toMatchObject({ name: 'Stars', section: 'ASTR 102, Section 1' })
    await as(marsh, `/classes/${classId}`, init('PATCH', { name: 'Stars and Galaxies', section: null }))
    expect((await results()).class).toMatchObject({ name: 'Stars and Galaxies', section: null })
  })

  it('says whether students may finish later: not unless the professor lets them', async () => {
    const link = async (code: string) => (await student(`/links/${code}`)).body.data.finish_later
    const starts = async (code: string) => made(await student(`/links/${code}/sittings`, init('POST'))).finish_later
    const later = made(await as(marsh, `/classes/${classId}/assignments`,
      init('POST', { lab: 'hr', activity: 'census', finish_later: true })))
    expect([await link(later.code), await starts(later.code), (await results(later.id)).assignment.finish_later]).toEqual([true, true, true])
    expect([await link(assignment.code), await starts(assignment.code)]).toEqual([false, false])
    await as(marsh, `/assignments/${later.id}`, init('PATCH', { due_on: null }))
    expect(await link(later.code)).toBe(true)
    await as(marsh, `/assignments/${later.id}`, init('PATCH', { finish_later: false }))
    expect([await link(later.code), await starts(later.code)]).toEqual([false, false])
    await as(marsh, `/assignments/${later.id}`, init('DELETE'))
  })

  it('bounds what one sitting can hold', async () => {
    const sitting = await sit()
    await database()`
      insert into lab_answers (sitting_id, step, first_answer, first_verdict, answer, verdict, tries)
      select ${sitting}, 'step-' || n, 'x', 'recorded', 'x', 'recorded', 1 from generate_series(1, 40) n`
    const { status, body } = await save(sitting, 'one-more', answer('x', 'recorded'))
    expect([status, body.error.code]).toEqual([409, 'limit_reached'])
    const [{ count }] = await database()`select count(*)::int from lab_answers where sitting_id = ${sitting}`
    expect(count).toBe(40)
  })

  it('keeps one professor out of another\'s classes', async () => {
    const other = await instructor('Someone Else')
    expect((await overview(other)).classes).toEqual([])
    const calls: [string, RequestInit][] = [
      [`/assignments/${assignment.id}`, {}],
      [`/assignments/${assignment.id}`, init('PATCH', { closed: true })],
      [`/assignments/${assignment.id}`, init('DELETE')],
      [`/assignments/${assignment.id}/students`, {}],
      [`/classes/${classId}`, init('PATCH', { name: 'Taken' })],
      [`/classes/${classId}`, init('DELETE')],
      [`/classes/${classId}/assignments`, init('POST', { lab: 'hr', activity: 'census' })],
    ]
    for (const [path, request] of calls) {
      expect([path, request.method, (await as(other, path, request)).status]).toEqual([path, request.method, 404])
    }
    expect((await overview()).classes[0].assignments.some((a) => a.id === assignment.id)).toBe(true)
  })

  it('deletes an assignment and a class with everything answered in them', async () => {
    const doomed = made(await as(marsh, '/classes', init('POST', { name: 'Doomed' }))).id
    const gone = made(await as(marsh, `/classes/${doomed}/assignments`, init('POST', { lab: 'hr', activity: 'census' })))
    const sitting = await sit(gone.code)
    await save(sitting, 'axes', answer('Upper left', 'correct'))
    expect((await as(marsh, `/classes/${doomed}`, init('DELETE'))).status).toBe(200)
    expect((await student(`/links/${gone.code}`)).status).toBe(404)
    expect((await save(sitting, 'near', answer('1', 'revealed'))).status).toBe(404)
    const [{ left }] = await database()`select count(*)::int as left from lab_answers where sitting_id = ${sitting}`
    expect(left).toBe(0)
  })

  it('keeps no name in a class that doesn\'t ask for one', async () => {
    const start = await student(`/links/${assignment.code}/sittings`, init('POST', { name: { first: 'Maya', last: 'Torres' } }))
    expect(made(start)).toEqual({ id: expect.any(String), named: false, finish_later: false })
    const [row] = await database()`
      select first_name, last_name, student_id from lab_sittings where id = ${start.body.data.id}`
    expect(row).toEqual({ first_name: null, last_name: null, student_id: null })
    const { body } = await as(marsh, `/assignments/${assignment.id}/students`)
    expect((body.data as AssignmentStudents).students).toEqual([])
  })
})

describeWithDatabase('a class that asks for names', () => {
  let marsh: TestSession
  let classId: string
  let assignment: { id: string; code: string }

  beforeAll(async () => {
    marsh = await instructor('names', 'Professor Marsh')
    classId = made(await as(marsh, '/classes', init('POST', { name: 'Stars', names: true }))).id
    assignment = made(await as(marsh, `/classes/${classId}/assignments`, init('POST', { lab: 'hr', activity: 'census' })))
  })
  afterAll(async () => {
    await deleteTestUsers()
    await closeDatabase()
  })

  const start = (first: string, last: string, code = assignment.code) =>
    student(`/links/${code}/sittings`, init('POST', { name: { first, last } }))
  const sit = async (first: string, last: string, code?: string): Promise<string> => made(await start(first, last, code)).id
  const students = async (id = assignment.id): Promise<AssignmentStudents> =>
    (await as(marsh, `/assignments/${id}/students`)).body.data
  const listed = async (id?: string) => (await students(id)).students.map((s) => `${s.last_name}, ${s.first_name}`)
  const one = async (id: string, who = marsh) => as(who, `/assignments/${assignment.id}/students/${id}`)
  const own = async (): Promise<Classroom['classes'][0]> => (await as(marsh, '')).body.data.classes[0]
  const another = async (): Promise<{ id: string; code: string }> =>
    made(await as(marsh, `/classes/${classId}/assignments`, init('POST', { lab: 'hr', activity: 'sizes' })))

  it('says so to the student, and starts nobody without a name', async () => {
    expect((await student(`/links/${assignment.code}`)).body.data.names).toBe(true)
    for (const request of [init('POST'), init('POST', {}), init('POST', { name: null })]) {
      const { status, body } = await student(`/links/${assignment.code}/sittings`, request)
      expect([status, body.error.code]).toEqual([409, 'name_required'])
    }
    for (const name of [{ first: 'Maya', last: '  ' }, { first: 'Maya' }, { first: 'M'.repeat(61), last: 'Torres' }]) {
      expect((await student(`/links/${assignment.code}/sittings`, init('POST', { name }))).status).toBe(400)
    }
  })

  it('lists who started by last name, with how their work went', async () => {
    const torres = await sit(' Maya ', 'Torres')
    await sit('Zoë', 'de la Cruz')
    await sit('Adam', 'Torres')
    const red = answer('A box around 900 stars', 'incorrect', { group: 'red' })
    const white = answer('A box around 810 stars', 'correct', { group: 'white' })
    await save(torres, 'select-wd', red, white, 2)
    await save(torres, 'near', answer('12', 'correct'))
    await save(torres, 'why', answer('A draft.', 'recorded'), answer('A better one.', 'recorded'), 2)

    const { students: all, class: owner } = await students()
    expect(owner).toMatchObject({ id: classId, names: true })
    expect(all.map((s) => [s.last_name, s.first_name])).toEqual([['de la Cruz', 'Zoë'], ['Torres', 'Adam'], ['Torres', 'Maya']])
    expect(all[2]).toMatchObject({ answered: 3, marked: 2, right_first: 1, finished_at: expect.any(String) })
    expect(all[1]).toMatchObject({ answered: 0, marked: 0, right_first: 0, finished_at: null })
    expect((await own()).named).toBe(3)

    const { body } = await one(all[2].id)
    const { student: maya, answers, previous, next } = body.data as StudentAnswers
    expect([maya.first_name, previous?.first_name, next]).toEqual(['Maya', 'Adam', null])
    expect(answers['select-wd']).toEqual({ first: red, last: white, tries: 2 })
    expect(answers.why).toMatchObject({ first: { answer: 'A draft.' }, last: { answer: 'A better one.', data: null } })
  })

  it('never gives the id that lets a browser write answers, nor a name beside the class\'s answers', async () => {
    const sitting = await sit('Ada', 'Marlowe')
    await save(sitting, 'why', answer('Because.', 'recorded'))
    const { students: all } = await students()
    const ada = all.find((s) => s.first_name === 'Ada')!
    for (const path of ['', `/students`, `/students/${ada.id}`]) {
      const text = JSON.stringify((await as(marsh, `/assignments/${assignment.id}${path}`)).body)
      expect(text).not.toContain(sitting)
      expect(text.includes('Marlowe')).toBe(path !== '')
    }
    expect((await save(ada.id, 'near', answer('1', 'revealed'))).status).toBe(404)
  })

  it('keeps one professor from another\'s students', async () => {
    const other = await instructor('Someone Else')
    const { students: [first] } = await students()
    expect((await as(other, `/assignments/${assignment.id}/students`)).status).toBe(404)
    expect((await one(first.id, other)).status).toBe(404)
    expect((await as(other, `/assignments/${assignment.id}/students/${first.id}`, init('DELETE'))).status).toBe(404)
    // Nor is a student found through another assignment, the professor's own.
    const elsewhere = await another()
    expect((await as(marsh, `/assignments/${elsewhere.id}/students/${first.id}`)).status).toBe(404)
    expect((await as(marsh, `/assignments/${elsewhere.id}/students/${first.id}`, init('DELETE'))).status).toBe(404)
    expect((await one(first.id)).status).toBe(200)
  })

  it('deletes one student\'s answers with their name', async () => {
    const { id, code } = await another()
    const sitting = await sit('Test', 'Run', code)
    await save(sitting, 'axes', answer('Upper left', 'correct'))
    const [{ id: run }] = (await students(id)).students
    expect((await as(marsh, `/assignments/${id}/students/${run}`, init('DELETE'))).status).toBe(200)
    expect(await listed(id)).toEqual([])
    const after = (await as(marsh, `/assignments/${id}`)).body.data as AssignmentResults
    expect([after.assignment.opened, after.answers]).toEqual([0, {}])
    expect((await save(sitting, 'near', answer('1', 'revealed'))).status).toBe(404)
  })

  it('gives no name after six months, deletes it, and keeps the answers', async () => {
    const { id, code } = await another()
    const [old] = [await sit('Old', 'Student', code), await sit('New', 'Student', code)]
    await save(old, 'axes', answer('Upper left', 'correct'))
    const sql = database()
    await sql`update lab_sittings set started_at = now() - interval '6 months' - interval '1 hour' where id = ${old}`
    // Before the daily deletion has run.
    expect(await listed(id)).toEqual(['Student, New'])
    const name = async () => (await sql`select first_name, last_name, student_id from lab_sittings where id = ${old}`)[0]
    const [{ student_id }] = await sql`select student_id from lab_sittings where id = ${old}`
    expect((await as(marsh, `/assignments/${id}/students/${student_id}`)).status).toBe(404)
    await scheduled(createScheduledController(), env)
    expect(await name()).toEqual({ first_name: null, last_name: null, student_id: null })
    expect(await listed(id)).toEqual(['Student, New'])
    const { assignment: after, answers } = (await as(marsh, `/assignments/${id}`)).body.data as AssignmentResults
    expect([after.opened, answers.axes[0].count]).toEqual([2, 1])
  })

  // Last: it changes the class.
  it('deletes its names when the professor stops asking, and not for another change', async () => {
    await as(marsh, `/classes/${classId}`, init('PATCH', { name: 'Stars and Galaxies', names: true }))
    const held = (await own()).named
    expect(held).toBeGreaterThan(0)
    // Students starting as it happens: each has finished, and is cleared, or finds no name is asked for.
    const [off, ...starting] = await Promise.all([
      as(marsh, `/classes/${classId}`, init('PATCH', { names: false })),
      ...Array.from({ length: 8 }, (_, i) => start('Late', `Student ${i}`)),
    ])
    expect(off.status).toBe(200)
    expect(starting.map((s) => s.status)).toEqual(starting.map(() => 201))
    expect(await own()).toMatchObject({ names: false, named: 0 })
    expect(await listed()).toEqual([])
    const [{ left }] = await database()`
      select count(*)::int as left from lab_sittings s join lab_assignments a on a.id = s.assignment_id
      where a.class_id = ${classId} and (s.first_name is not null or s.last_name is not null or s.student_id is not null)`
    expect(left).toBe(0)
    // Everyone's answers are still counted, and asking again brings no name back.
    await as(marsh, `/classes/${classId}`, init('PATCH', { names: true }))
    expect(await own()).toMatchObject({ names: true, named: 0 })
    expect(((await as(marsh, `/assignments/${assignment.id}`)).body.data as AssignmentResults).assignment.opened)
      .toBeGreaterThanOrEqual(12)
  })
})
