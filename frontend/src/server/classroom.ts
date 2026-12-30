// Server functions for the classroom: a professor's dashboard (/classroom), and the student
// links it makes (/a/<code>). Each relays what the API's /classroom routes answer
// (api/src/classroom/), as `{ data }` or `{ error }`.
//
// A professor's calls carry their session, which the API checks, with whether the account is
// an instructor's. A student's carry nothing about them but the name their class may ask for,
// once, to start: after that the API knows a sitting by its random id alone. The functions that
// change something are POSTs, and TanStack Start refuses a call from any other origin
// (AGENTS.md, Security headers).
//
// The API knows labs, activities and steps only by their ids. This site has the labs
// (lib/labs.ts), so it checks them here: nothing is assigned, or answered, that isn't there.
import { createServerFn } from "@tanstack/react-start";
import type {
  AssignmentResults,
  AssignmentStudents,
  Classroom,
  StudentAnswers,
  StudentLink,
} from "api/rpc";
import { asks, type Outcome } from "#/components/labs/engine";
import type { SaveResult } from "#/components/labs/assignment";
import type { StudentName } from "#/components/labs/saved";
import { activityOf, labOf } from "#/lib/labs";
import { classroomApi, type ClassroomApi } from "./api";
import { keyTo } from "./lab-keys";
import { markUncacheable } from "./page-cache";
import { sessionCookie } from "./session";

/** What a call came to: the data, or why not, as the API's own errors are shaped. */
export type Answer<T> =
  | { data: T; error?: undefined }
  | { error: { code: string; message: string }; data?: undefined };

const SIGNED_OUT = {
  error: { code: "sign_in_required", message: "Sign in to open your classes." },
};

/** An API answer's body, as it came. The API's error types aren't in its RPC types. */
async function relay<T>(request: Promise<{ json: () => Promise<unknown> }>): Promise<Answer<T>> {
  return (await (await request).json()) as Answer<T>;
}

/** A call for the signed-in visitor. Without a session the API isn't called at all. */
async function asProfessor<T>(
  call: (client: ClassroomApi) => Promise<{ json: () => Promise<unknown> }>,
): Promise<Answer<T>> {
  const session = sessionCookie();
  return session ? relay<T>(call(classroomApi({ session }))) : SIGNED_OUT;
}

/** An id as a path parameter: hc doesn't encode them. */
const byId = (id: string) => ({ param: { id: encodeURIComponent(String(id)) } });

/** The signed-in professor's classes, with what is assigned and how it went. */
export const getClassroom = createServerFn({ method: "GET" }).handler(() =>
  asProfessor<Classroom>((client) => client.$get()),
);

export interface ClassInput {
  name: string;
  section: string | null;
  /** Whether its students type their names to start. */
  names: boolean;
}

export const createClass = createServerFn({ method: "POST" })
  .validator((input: ClassInput) => input)
  .handler(({ data: { name, section, names } }) =>
    asProfessor<{ id: string }>((client) =>
      client.classes.$post({ json: { name, section, names } }),
    ),
  );

/** Changes what it's given and leaves the rest. `names: false` deletes the class's names for good. */
export const updateClass = createServerFn({ method: "POST" })
  .validator((input: Partial<ClassInput> & { id: string }) => input)
  .handler(({ data: { id, name, section, names } }) =>
    asProfessor<{ id: string }>((client) =>
      client.classes[":id"].$patch({ ...byId(id), json: { name, section, names } }),
    ),
  );

export const deleteClass = createServerFn({ method: "POST" })
  .validator((input: { id: string }) => input)
  .handler(({ data: { id } }) =>
    asProfessor<{ id: string }>((client) => client.classes[":id"].$delete(byId(id))),
  );

export const assignActivity = createServerFn({ method: "POST" })
  .validator(
    (input: {
      classId: string;
      lab: string;
      activity: string;
      dueOn: string | null;
      /** Whether students' work stays in their browser, so they can stop and carry on. */
      finishLater: boolean;
    }) => input,
  )
  .handler(
    async ({
      data: { classId, lab, activity, dueOn, finishLater },
    }): Promise<Answer<{ id: string; code: string }>> => {
      const found = labOf(lab);
      if (!found || !activityOf(found, activity)) {
        return { error: { code: "not_found", message: "There is no such activity." } };
      }
      return asProfessor((client) =>
        client.classes[":id"].assignments.$post({
          ...byId(classId),
          json: { lab, activity, due_on: dueOn, finish_later: finishLater },
        }),
      );
    },
  );

export const updateAssignment = createServerFn({ method: "POST" })
  .validator(
    (input: { id: string; dueOn?: string | null; closed?: boolean; finishLater?: boolean }) =>
      input,
  )
  .handler(({ data: { id, dueOn, closed, finishLater } }) =>
    asProfessor<{ id: string }>((client) =>
      client.assignments[":id"].$patch({
        ...byId(id),
        json: { due_on: dueOn, closed, finish_later: finishLater },
      }),
    ),
  );

export const deleteAssignment = createServerFn({ method: "POST" })
  .validator((input: { id: string }) => input)
  .handler(({ data: { id } }) =>
    asProfessor<{ id: string }>((client) => client.assignments[":id"].$delete(byId(id))),
  );

/** An assignment's results, with the key to its activity: each step's full answer, by step id. */
export type Results = AssignmentResults & { keys: Record<string, string> };

/** One assignment, and what its students answered. The API gives it to an instructor only. */
export const getResults = createServerFn({ method: "GET" })
  .validator((input: { id: string }) => input)
  .handler(async ({ data: { id } }): Promise<Answer<Results>> => {
    const answer = await asProfessor<AssignmentResults>((client) =>
      client.assignments[":id"].$get(byId(id)),
    );
    if (answer.error) return answer;
    const { lab, activity } = answer.data.assignment;
    return { data: { ...answer.data, keys: keyTo(lab, activity) ?? {} } };
  });

/** One assignment's students, for a class that asks for names. Kept apart from its results, which show none. */
export const getStudents = createServerFn({ method: "GET" })
  .validator((input: { id: string }) => input)
  .handler(({ data: { id } }) =>
    asProfessor<AssignmentStudents>((client) => client.assignments[":id"].students.$get(byId(id))),
  );

const byStudent = ({ id, student }: { id: string; student: string }) => ({
  param: { id: encodeURIComponent(String(id)), student: encodeURIComponent(String(student)) },
});

/** What one student answered. */
export const getStudent = createServerFn({ method: "GET" })
  .validator((input: { id: string; student: string }) => input)
  .handler(({ data }) =>
    asProfessor<StudentAnswers>((client) =>
      client.assignments[":id"].students[":student"].$get(byStudent(data)),
    ),
  );

/** Deletes one student's name and answers. */
export const deleteStudent = createServerFn({ method: "POST" })
  .validator((input: { id: string; student: string }) => input)
  .handler(({ data }) =>
    asProfessor<{ id: string }>((client) =>
      client.assignments[":id"].students[":student"].$delete(byStudent(data)),
    ),
  );

const byCode = (code: string) => ({ param: { code: encodeURIComponent(String(code)) } });

/** What a student link leads to. */
export const openLink = createServerFn({ method: "GET" })
  .validator((input: { code: string }) => input)
  .handler(({ data: { code } }) => {
    // Its due date can change, and whether it still takes answers.
    markUncacheable("it shows an assignment");
    return relay<StudentLink>(classroomApi().links[":code"].$get(byCode(code)));
  });

/**
 * Starts one student's run through an assignment. Its id is kept by their browser alone.
 * `named` says whether the class keeps the name given, which it does only where it asks for one,
 * and `finish_later` whether the browser is to keep their work.
 */
export const startSitting = createServerFn({ method: "POST" })
  .validator((input: { code: string; name: StudentName | null }) => input)
  .handler(({ data: { code, name } }) =>
    relay<{ id: string; named: boolean; finish_later: boolean }>(
      classroomApi().links[":code"].sittings.$post({ ...byCode(code), json: { name } }),
    ),
  );

/** Longer than any answer the labs take (LabStep's text box holds 2,000 characters). */
const ANSWER_MAX = 4000;

/** A plain copy, as it's stored: no undefined in it. */
const plain = (data: Outcome["data"]) => (data ? JSON.parse(JSON.stringify(data)) : null);

/** Saves a student's answer to one step. Safe to send again: the API keeps the latest. */
export const saveAnswer = createServerFn({ method: "POST" })
  .validator(
    (input: {
      sitting: string;
      lab: string;
      activity: string;
      step: string;
      outcome: Pick<Outcome, "answer" | "verdict" | "data" | "attempts" | "first">;
    }) => input,
  )
  .handler(async ({ data: { sitting, lab, activity, step, outcome } }): Promise<SaveResult> => {
    const found = labOf(lab);
    const asking = found && activityOf(found, activity)?.steps.filter(asks);
    if (!asking?.some((s) => s.id === step)) return "stopped";
    const { first, answer, verdict, data, attempts } = outcome;
    const res = await classroomApi().sittings[":id"].answers[":step"].$put({
      param: { id: encodeURIComponent(String(sitting)), step: encodeURIComponent(step) },
      json: {
        first: {
          answer: first.answer.slice(0, ANSWER_MAX),
          verdict: first.verdict,
          data: plain(first.data),
        },
        answer: answer.slice(0, ANSWER_MAX),
        verdict,
        data: plain(data),
        tries: Math.min(attempts, 1000),
        questions: asking.length,
      },
    });
    if (res.ok) return "saved";
    // A refusal won't change by asking again: the assignment is closed or gone. A rate
    // limit or a failure may.
    return res.status !== 429 && res.status < 500 ? "stopped" : "retry";
  });
