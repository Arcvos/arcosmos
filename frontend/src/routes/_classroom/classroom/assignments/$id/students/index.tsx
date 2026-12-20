import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { DownloadIcon } from "lucide-react";
import type { AssignmentStudents } from "api/rpc";
import { cn } from "cn";
import {
  AssignmentPage,
  DidNotLoad,
  loaded,
  NoAssignment,
} from "#/components/classroom/AssignmentPage";
import { count, isLate, timeText } from "#/components/classroom/format";
import { assignedActivity, creditAdvice, questionsOf } from "#/components/classroom/insight";
import { Moment, useTimeZone } from "#/components/classroom/Moment";
import {
  fileName,
  secondsOf,
  studentName,
  studentsCsv,
  typicalSeconds,
} from "#/components/classroom/students";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardBody, CardTitle } from "#/components/ui/card";
import { Facts, FINE_PRINT } from "#/components/ui/facts";
import { FOCUS } from "#/components/ui/looks";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { saveFile } from "#/lib/csv";
import { pageHead } from "#/lib/site";
import { getStudents } from "#/server/classroom";

// Who has done an assignment, for a class that asks its students for their names: when each
// finished and how it went, to read or to take to wherever a professor keeps their grades. It
// gives no grade.
export const Route = createFileRoute("/_classroom/classroom/assignments/$id/students/")({
  loader: async ({ params, location }) => {
    const students = loaded(await getStudents({ data: { id: params.id } }), location.href);
    // A class that doesn't ask has no such list, as one that stopped asking since.
    if (students.data && !students.data.class.names) {
      throw redirect({ to: "/classroom/assignments/$id", params });
    }
    return students;
  },
  head: ({ loaderData }) => {
    const { assignment } = loaderData?.data ?? {};
    const title = assignment && assignedActivity(assignment)?.activity.title;
    return pageHead({
      title: `${title ? `Students: ${title}` : "Students"} | Arcosmos`,
      description: "Who has finished an assignment.",
      noindex: true,
    });
  },
  component: StudentsPage,
  notFoundComponent: NoAssignment,
});

function StudentsPage() {
  const { data, error } = Route.useLoaderData();
  if (error !== null) return <DidNotLoad title="Students" error={error} />;
  return (
    <AssignmentPage
      key={data.assignment.id}
      of={data}
      tab="Students"
      action={data.students.length > 0 && <Download of={data} />}
    >
      <Students of={data} />
    </AssignmentPage>
  );
}

function Download({ of }: { of: AssignmentStudents }) {
  const { assignment, students } = of;
  const found = assignedActivity(assignment);
  return (
    <Button
      size="lg"
      onClick={() =>
        saveFile(
          studentsCsv(students, {
            questions: found ? questionsOf(found.activity).length : 0,
            dueOn: assignment.due_on,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }),
          `${fileName(of.class.name, of.class.section, assignment.activity)}.csv`,
        )
      }
    >
      <DownloadIcon />
      Download as CSV
    </Button>
  );
}

function Students({ of }: { of: AssignmentStudents }) {
  const { assignment, students } = of;
  const found = assignedActivity(assignment);
  const questions = found && questionsOf(found.activity).length;
  const zone = useTimeZone();
  const finished = students.filter((s) => s.finished_at !== null).length;
  // Whose day a due date ends with is the professor's, known once the page is in their browser.
  const late = zone ? students.filter((s) => isLate(s.finished_at, assignment.due_on, zone)) : [];
  const typical = typicalSeconds(students);
  const unnamed = assignment.opened - students.length;
  const others = unnamed > 0 && (
    <p>
      {count(unnamed, students.length > 0 ? "other student" : "student")}{" "}
      {unnamed === 1 ? "isn't" : "aren't"} listed: their answers have no name, since they started
      before this class asked for one, or over six months ago.
    </p>
  );

  if (students.length === 0) {
    return (
      <Card className="max-w-2xl">
        <CardTitle text="Each student is listed here once they type their name and start the lab from your link.">
          No names yet
        </CardTitle>
        {others && <div className="leading-relaxed text-muted-foreground">{others}</div>}
      </Card>
    );
  }
  return (
    <Card flush>
      <CardBody className="border-b">
        <Facts
          columns={3}
          className="max-w-lg"
          facts={[
            {
              label: "Finished",
              value: `${finished} of ${students.length}`,
              source: "Students who answered every question, of those who started",
            },
            {
              label: "Late",
              value: assignment.due_on ? late.length : "—",
              source: assignment.due_on
                ? "Finished after the day it was due, by your clock"
                : "It has no due date",
            },
            {
              label: "Typical time",
              value: typical === null ? "—" : timeText(typical),
              source: "Half of those who finished took less, from opening it to the last answer",
            },
          ]}
        />
      </CardBody>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Student</TableHead>
            <TableHead>Finished</TableHead>
            <TableHead>Questions answered</TableHead>
            <TableHead>Right first try</TableHead>
            <TableHead>Time</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {students.map((student) => {
            const seconds = secondsOf(student);
            return (
              <TableRow key={student.id}>
                <TableCell className="font-semibold">
                  <Link
                    to="/classroom/assignments/$id/students/$student"
                    params={{ id: assignment.id, student: student.id }}
                    className={cn(
                      FOCUS,
                      "block max-w-44 truncate rounded-sm transition-colors hover:text-nebula-soft sm:max-w-80",
                    )}
                  >
                    {studentName(student)}
                  </Link>
                </TableCell>
                <TableCell>
                  {student.finished_at ? (
                    <span className="flex items-center gap-2">
                      <Moment at={student.finished_at} form="short" />
                      {late.includes(student) && <Badge variant="outline">Late</Badge>}
                    </span>
                  ) : (
                    <span className="text-warm">Not finished</span>
                  )}
                </TableCell>
                <TableCell className="tabular-nums">
                  {student.answered}
                  {questions !== null && ` of ${questions}`}
                </TableCell>
                <TableCell className="tabular-nums">
                  {student.marked > 0 ? `${student.right_first} of ${student.marked}` : "—"}
                </TableCell>
                <TableCell className="tabular-nums">
                  {seconds === null ? "—" : timeText(seconds)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <div className={cn(FINE_PRINT, "flex flex-col gap-1.5 border-t px-5 py-4 *:max-w-3xl")}>
        {others}
        {found && <p>{creditAdvice(found.activity)}</p>}
        <p>
          Names are as students typed them. Each is deleted six months after that student started,
          and the answers stay without it.
        </p>
      </div>
    </Card>
  );
}
