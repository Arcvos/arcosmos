import { Link, Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { ClassroomPage } from "#/components/classroom/ClassroomPage";
import { today } from "#/components/classroom/format";
import { PageHeading } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { Message } from "#/components/ui/message";
import { getClassroom } from "#/server/classroom";

// The professors' dashboard: everything under /classroom (a pathless layout, its pages are in
// routes/_classroom/). It is for a signed-in instructor: anyone signed out goes to sign in and
// comes back, and someone whose account isn't an instructor's is told how to become one.
// It loads their classes, which every page here needs (useClasses in ClassroomPage.tsx), with
// each assignment's figures. Its pages have a header of their own, not the site's.
export const Route = createFileRoute("/_classroom")({
  staticData: { siteChrome: false },
  loader: async ({ location }) => {
    const answer = await getClassroom();
    if (answer.error?.code === "sign_in_required") {
      throw redirect({ to: "/sign-in", search: { redirect: location.href } });
    }
    return {
      classroom: answer.data ?? null,
      error: answer.error?.message ?? null,
      today: today(),
    };
  },
  component: ClassroomLayout,
});

function ClassroomLayout() {
  const { classroom, error } = Route.useLoaderData();
  if (!classroom) {
    return (
      <ClassroomPage current={null}>
        <PageHeading title="Your classes" />
        <Message tone="error" title="Your classes didn't load">
          <p>{error} Reload the page to try again.</p>
        </Message>
      </ClassroomPage>
    );
  }
  if (!classroom.instructor) {
    return (
      <ClassroomPage current={null}>
        <PageHeading title="Your classes" />
        <Message title="This account isn't an instructor's yet">
          <p>
            Classes, results and answer keys are for instructors, and each account is set up by
            hand. Write to us with your name, where you teach and what, from the address you'd like
            us to answer.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild variant="main">
              <Link to="/contact">Ask for an instructor account</Link>
            </Button>
            <Button asChild>
              <Link to="/labs">See the labs</Link>
            </Button>
          </div>
        </Message>
      </ClassroomPage>
    );
  }
  return <Outlet />;
}
