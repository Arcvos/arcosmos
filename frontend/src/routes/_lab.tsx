import { Outlet, createFileRoute, useMatches } from "@tanstack/react-router";
import { LabExit, LabFullscreen } from "#/components/labs/shell/LabChrome";
import { LabFrame } from "#/components/labs/shell/LabFrame";
import { labShellOf } from "#/components/labs/shell/route";

// The layout every lab runs in, at whatever path its page has (a pathless route: the pages
// are under routes/_lab/). A lab takes the whole window: the root leaves out the site header
// and footer (`siteChrome`), and the frame (components/labs/shell/) fills the window with the
// lab's drawing, the way out and full screen in its top corners. The page under it places
// the rest: its steps, its card, notes on the drawing. Its route gives the lab's name and
// the way out as `labShell`, from its beforeLoad.
//
// A page here that gives no `labShell` keeps the site's page, header and footer included:
// the H–R lab's activities, which share their route with the habitable zone's
// (routes/_lab/labs/$lab/$activity.tsx) and aren't moved into the frame yet.
export const Route = createFileRoute("/_lab")({
  staticData: { siteChrome: "outside-labs" },
  component: LabLayout,
});

function LabLayout() {
  const shell = useMatches({ select: labShellOf });
  if (!shell) return <Outlet />;
  return (
    <LabFrame>
      <Outlet />
      <LabExit {...shell} />
      <LabFullscreen />
    </LabFrame>
  );
}
