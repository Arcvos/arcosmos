import { useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon, TrashIcon } from "lucide-react";
import type { Student, StudentAnswers } from "api/rpc";
import { DidNotLoad, loaded } from "#/components/classroom/AssignmentPage";
import { BackLink, ClassroomPage, useFreshResults } from "#/components/classroom/ClassroomPage";
import { timeText } from "#/components/classroom/format";
import { ConfirmDelete } from "#/components/classroom/forms";
import { assignedActivity, questionsOf } from "#/components/classroom/insight";
import { Moment } from "#/components/classroom/Moment";
import { MoreMenu } from "#/components/classroom/MoreMenu";
import { StudentSheet } from "#/components/classroom/StudentSheet";
import { secondsOf, studentName } from "#/components/classroom/students";
import { useAction } from "#/components/classroom/useAction";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { Message } from "#/components/ui/message";
import { pageHead } from "#/lib/site";
import { deleteStudent, getStudent } from "#/server/classroom";

// What one student answered, for a class that asks for names: to read before they come to ask,
// or to see who wrote what. Their name stays out of the page's title, and so out of the
// browser's history.
export const Route = createFileRoute("/_classroom/classroom/assignments/$id/students/$student")({
  loader: async ({ params, location }) =>
    loaded(await getStudent({ data: { id: params.id, student: params.student } }), location.href),
  head: () =>
    pageHead({
      title: "One student's answers | Arcosmos",
      description: "What one student answered.",
      noindex: true,
    }),
  component: StudentPage,
  notFoundComponent: NoStudent,
});

function NoStudent() {
  const { id } = Route.useParams();
  return (
    <ContentPage>
      <PageHeading
        eyebrow={
          <BackLink to="/classroom/assignments/$id/students" params={{ id }} label="Students" />
        }
        title="There's no such student"
      >
        <p>
          Their name or their answers have been deleted, or the assignment belongs to another
          account.
        </p>
      </PageHeading>
    </ContentPage>
  );
}

function StudentPage() {
  const { data, error } = Route.useLoaderData();
  if (error !== null) return <DidNotLoad title="Answers" error={error} />;
  return <StudentOf key={data.student.id} of={data} />;
}

function StudentOf({ of }: { of: StudentAnswers }) {
  useFreshResults();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const { busy, problem, run } = useAction();
  const { assignment, student, previous, next } = of;
  const { id } = assignment;
  const found = assignedActivity(assignment);
  const seconds = secondsOf(student);
  return (
    <ClassroomPage current="Classes" assign={of.class.id}>
      <PageHeading
        eyebrow={
          <BackLink to="/classroom/assignments/$id/students" params={{ id }} label="Students" />
        }
        title={studentName(student)}
        action={
          <div className="flex flex-wrap items-center gap-2 max-sm:[&_a]:px-3">
            {previous && (
              <Beside of={previous} assignment={id} label="Previous student">
                <ChevronLeftIcon />
                <span className="truncate">{studentName(previous)}</span>
              </Beside>
            )}
            {next && (
              <Beside of={next} assignment={id} label="Next student">
                <span className="truncate">{studentName(next)}</span>
                <ChevronRightIcon />
              </Beside>
            )}
            <MoreMenu
              trigger={{ size: "icon-lg", "aria-label": "More for this student" }}
              choices={[
                {
                  icon: <TrashIcon />,
                  label: "Delete this student's answers",
                  onChoose: () => setDeleting(true),
                },
              ]}
            />
          </div>
        }
      >
        <p>
          {found?.activity.title ?? assignment.activity}.{" "}
          {seconds !== null ? (
            <>
              Finished <Moment at={student.finished_at!} />, in {timeText(seconds, "long")}.
            </>
          ) : (
            <>
              Started <Moment at={student.started_at} />, and hasn't finished.
            </>
          )}
        </p>
      </PageHeading>
      {deleting && (
        <ConfirmDelete
          title="Delete this student's answers?"
          label="Delete the answers"
          keep="Keep them"
          busy={busy}
          problem={problem}
          onDelete={() =>
            void run(
              () => deleteStudent({ data: { id, student: student.id } }),
              () => navigate({ to: "/classroom/assignments/$id/students", params: { id } }),
            )
          }
          onCancel={() => setDeleting(false)}
        >
          Their name and everything they answered are deleted, and the class's results no longer
          count them. They can do the lab again from your link. This can't be undone.
        </ConfirmDelete>
      )}
      {found ? (
        <StudentSheet questions={questionsOf(found.activity)} answers={of.answers} />
      ) : (
        <Message title="This activity is no longer offered">
          <p>Its questions can't be shown, so neither can what this student answered.</p>
        </Message>
      )}
    </ClassroomPage>
  );
}

/** The way to a student either side of this one in the list. */
function Beside({
  of,
  assignment,
  label,
  children,
}: {
  of: Pick<Student, "id">;
  assignment: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Button asChild size="lg" className="max-w-36 sm:max-w-48">
      <Link
        to="/classroom/assignments/$id/students/$student"
        params={{ id: assignment, student: of.id }}
        title={label}
      >
        {children}
      </Link>
    </Button>
  );
}
