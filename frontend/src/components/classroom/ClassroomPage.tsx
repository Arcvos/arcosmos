// The professors' dashboard (/classroom): the frame its pages share. A header of its own, for
// the two places a professor goes, and the page under it: its PageHeading, then its cards.
// Nothing of the site's menus.
import { useEffect } from "react";
import { Link, getRouteApi, useRouter } from "@tanstack/react-router";
import { ArrowLeftIcon, PlusIcon } from "lucide-react";
import { cn } from "cn";
import { HomeLink } from "#/components/brand/HomeLink";
import { AccountMenu } from "#/components/layout/AccountMenu";
import { Button } from "#/components/ui/button";
import { SEGMENTS, segment } from "#/components/ui/controls";
import { LINK_BUTTON } from "#/components/ui/looks";

/** The signed-in professor's classes, which the layout loads (routes/_classroom.tsx). */
export function useClasses() {
  return getRouteApi("/_classroom").useLoaderData({
    select: ({ classroom }) => classroom!.classes,
  });
}

/** How often a page showing results asks for them again while it's being looked at. */
const REFRESH_MS = 20_000;

/** Keeps a page's results current: a class may be answering as its professor watches. */
export function useFreshResults() {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void router.invalidate();
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
}

const PLACES = [
  { to: "/classroom", label: "Classes" },
  { to: "/classroom/labs", label: "Labs" },
] as const;

export function ClassroomPage({
  current,
  assign = false,
  children,
}: {
  /** Which of the header's two places this page is in, or none. */
  current: "Classes" | "Labs" | null;
  /** Offers to assign a lab, from the header: to the class with this id, or to one they choose. */
  assign?: boolean | string;
  children: React.ReactNode;
}) {
  return (
    <div className="gutter min-h-dvh pb-20">
      <div className="mx-auto flex max-w-7xl flex-col">
        <header className="flex min-h-(--header-height) flex-wrap items-center gap-x-4 gap-y-1 py-1 sm:gap-x-7">
          <HomeLink />
          {/* On a phone, the rest goes on a line of its own: there's no room beside the name. */}
          <span aria-hidden className="basis-full sm:hidden" />
          <nav aria-label="Classroom" className={SEGMENTS}>
            {PLACES.map(({ to, label }) => (
              <Link
                key={to}
                to={to}
                aria-current={label === current ? "page" : undefined}
                className={cn(segment(label === current), "px-3 sm:px-4")}
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {assign && (
              <Button asChild variant="main" size="lg" className="hidden sm:inline-flex">
                <Link
                  to="/classroom/labs"
                  search={typeof assign === "string" ? { class: assign } : {}}
                >
                  <PlusIcon />
                  Assign a lab
                </Link>
              </Button>
            )}
            <AccountMenu onPhone />
          </div>
        </header>
        <main className="flex flex-col gap-5 pt-6">{children}</main>
      </div>
    </div>
  );
}

/** The way back to the page this one was opened from: its heading's eyebrow, or over a card's. */
export function BackLink({
  label,
  ...to
}: { label: string } & (
  | { to: "/classroom" | "/classroom/labs" }
  | { to: "/classroom/assignments/$id/students"; params: { id: string } }
)) {
  return (
    <Link {...to} className={cn(LINK_BUTTON, "flex w-fit items-center gap-1.5 text-sm")}>
      <ArrowLeftIcon className="size-4" />
      {label}
    </Link>
  );
}
