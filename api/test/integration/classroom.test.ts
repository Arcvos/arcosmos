// The classroom, end to end: a professor makes a class and assigns a lab, students answer
// through its link, and the results say what they answered.
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { AssignmentResults, Classroom, StudentLink } from '../../src/classroom/schemas.ts'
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
    init('PUT', { first, answer: latest.answer, verdict: latest.verdict, tries, questions }))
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

  it('gives an instructor their classes and what is assigned', async () => {
    const data = await overview()
    expect(data.instructor).toEqual({ name: 'Professor Marsh', school: 'Test University' })
    expect(data.classes.map((c) => [c.name, c.section])).toEqual([['Stars and Galaxies', 'ASTR 102, Section 1']])
    expect(data.classes[0].assignments[0]).toMatchObject({
      id: assignment.id, code: assignment.code, lab: 'hr', activity: 'census', due_on: '2027-02-12',
      closed_at: null, opened: 0, finished: 0, typical_seconds: null, steps: [],
    })
  })

  it('leads a student from the link to what it assigns, however the code is typed', async () => {
    const typed = `${assignment.code.slice(0, 4)}-${assignment.code.slice(4)}`.toUpperCase()
    const { status, body } = await student(`/links/${typed}`)
    expect(status).toBe(200)
    expect(body.data satisfies StudentLink).toEqual({
      code: assignment.code, lab: 'hr', activity: 'census', due_on: '2027-02-12', closed: false,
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
    expect(owner).toEqual({ id: classId, name: 'Stars and Galaxies', section: 'ASTR 102, Section 1' })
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
})
