// One assignment, as its pages share it: its heading with the link to copy, the key and the
// menu, then the two ways to read it, by question and, for a class that asks for names, by
// student. Read again as it's watched, so a class can answer while its professor looks on.
import { useState } from "react";
import { Link, notFound, redirect } from "@tanstack/react-router";
import { KeyRoundIcon, LoaderCircleIcon } from "lucide-react";
import type { AssignedClass, Assignment } from "api/rpc";
import { cn } from "cn";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { SEGMENTS, segment } from "#/components/ui/controls";
import { Message } from "#/components/ui/message";
import type { Answer } from "#/server/classroom";
import { AssignmentMenu, AssignmentPanel, type AssignmentChange } from "./AssignmentMenu";
import { BackLink, ClassroomPage, useFreshResults } from "./ClassroomPage";
import { CopyLink } from "./CopyLink";
import { classLine, dayText } from "./format";
import { assignedActivity } from "./insight";
import { useKey } from "./useKey";

/**
 * What a page about an assignment loads: its data, or why there's none. Someone signed out is
 * sent to sign in and back to `href`, and what isn't there, or isn't theirs, is a 404.
 */
export function loaded<T>(
  answer: Answer<T>,
  href: string,
): { data: T; error: null } | { data: null; error: string } {
  if (!answer.error) return { data: answer.data, error: null };
  const { code, message } = answer.error;
  if (code === "sign_in_required") {
    throw redirect({ to: "/sign-in", search: { redirect: href } });
  }
  if (code === "not_found" || code === "invalid_request") throw notFound();
  return { data: null, error: message };
}

const BACK = <BackLink to="/classroom" label="Classes" />;

export function NoAssignment() {
  return (
    // A page that isn't there keeps the site's header, so it has none of the dashboard's.
    <ContentPage>
      <PageHeading eyebrow={BACK} title="There's no such assignment">
        <p>It may have been deleted, or it belongs to another account.</p>
      </PageHeading>
    </ContentPage>
  );
}

/** A page whose data didn't load, under its own name. */
export function DidNotLoad({ title, error }: { title: string; error: string }) {
  return (
    <ClassroomPage current="Classes">
      <PageHeading eyebrow={BACK} title={title} />
      <Message tone="error" title={`The ${title.toLowerCase()} didn't load`}>
        <p>{error} Reload the page to try again.</p>
      </Message>
    </ClassroomPage>
  );
}

const TABS = [
  { to: "/classroom/assignments/$id", label: "Questions" },
  { to: "/classroom/assignments/$id/students", label: "Students" },
] as const;

export function AssignmentPage({
  of: { assignment, class: owner },
  tab,
  action,
  children,
}: {
  of: { assignment: Assignment; class: AssignedClass };
  tab: (typeof TABS)[number]["label"];
  /** A button for what the tab shows, level with the tabs. */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  useFreshResults();
  const found = assignedActivity(assignment);
  const [change, setChange] = useState<AssignmentChange | null>(null);
  const key = useKey(`/classroom/assignments/${assignment.id}`);
  return (
    <ClassroomPage current="Classes" assign={owner.id}>
      <PageHeading
        eyebrow={BACK}
        title={found?.activity.title ?? assignment.activity}
        action={
          // Tighter on a phone, where the three share a row.
          <div className="flex flex-wrap items-center gap-2 max-sm:[&_button]:px-3">
            <CopyLink code={assignment.code} words />
            {found && (
              <Button
                size="lg"
                disabled={key.busy !== null}
                onClick={() => void key.open(found.lab, found.activity.id)}
              >
                {key.busy ? <LoaderCircleIcon className="animate-spin" /> : <KeyRoundIcon />}
                Answer key
              </Button>
            )}
            <AssignmentMenu
              closed={assignment.closed_at !== null}
              finishLater={assignment.finish_later}
              onChoose={setChange}
            />
          </div>
        }
      >
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {classLine(owner)}.{" "}
          {assignment.due_on ? `Due ${dayText(assignment.due_on)}.` : "No due date."}
          {assignment.finish_later && " Students can finish later."}
          {assignment.closed_at && <Badge variant="outline">Closed</Badge>}
        </p>
      </PageHeading>
      {key.problem && (
        <Message tone="error" title="The key didn't open">
          <p>{key.problem.message}</p>
        </Message>
      )}
      {change && (
        <AssignmentPanel
          key={change}
          change={change}
          assignment={assignment}
          onDone={() => setChange(null)}
        />
      )}
      {owner.names && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Results by" className={SEGMENTS}>
            {TABS.map(({ to, label }) => (
              <Link
                key={to}
                to={to}
                params={{ id: assignment.id }}
                resetScroll={false}
                aria-current={label === tab ? "page" : undefined}
                className={cn(segment(label === tab), "px-4")}
              >
                {label}
              </Link>
            ))}
          </nav>
          {action}
        </div>
      )}
      {children}
    </ClassroomPage>
  );
}
