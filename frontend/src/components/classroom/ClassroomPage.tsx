// The professors' dashboard (/classroom): the frame its pages share. A header of its own, for
// the two places a professor goes, and the page under it. Nothing of the site's menus.
import { useEffect } from "react";
import { Link, getRouteApi, useRouter } from "@tanstack/react-router";
import { ArrowLeftIcon, PlusIcon } from "lucide-react";
import { cn } from "cn";
import { Wordmark } from "#/components/brand/Wordmark";
import { AccountMenu } from "#/components/layout/AccountMenu";
import { Button } from "#/components/ui/button";
import { SEGMENTS, segment } from "#/components/ui/controls";
import { FOCUS } from "#/components/ui/looks";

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
  /** Offers to assign a lab, from the header. */
  assign?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="gutter min-h-dvh pb-20">
      <div className="mx-auto flex max-w-7xl flex-col">
        <header className="flex h-19 items-center gap-4 sm:gap-7">
          <Link to="/" aria-label="Arcosmos home" className={cn(FOCUS, "shrink-0 rounded-sm py-2")}>
            <Wordmark />
          </Link>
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
                <Link to="/classroom/labs">
                  <PlusIcon />
                  Assign a lab
                </Link>
              </Button>
            )}
            <AccountMenu onPhone />
          </div>
        </header>
        <main className="flex flex-col gap-5 pt-4">{children}</main>
      </div>
    </div>
  );
}

/**
 * A page's title, what's under it, and its buttons at the right: level with the way back, where
 * there is one, so a long title has the whole width. On a phone they come after the title.
 */
export function ClassroomHeading({
  back,
  title,
  text,
  actions,
}: {
  /** The page this one was opened from. */
  back?: { to: "/classroom" | "/classroom/labs"; label: string };
  title: string;
  text?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        back
          ? "grid gap-x-6 gap-y-3 md:grid-cols-[1fr_auto] md:items-center"
          : "flex flex-wrap items-end justify-between gap-x-6 gap-y-4",
      )}
    >
      {back && <BackLink {...back} />}
      <header className={cn("flex min-w-0 flex-col gap-2", back && "md:col-span-2 md:row-start-2")}>
        <h1 className="heading text-4xl wrap-break-word">{title}</h1>
        {text && <div className="max-w-[64ch] text-md text-muted-foreground">{text}</div>}
      </header>
      {/* Tighter on a phone, where three buttons share a row. */}
      {actions && (
        <div className="flex flex-wrap items-center gap-2 max-sm:[&_button]:px-3">{actions}</div>
      )}
    </div>
  );
}

export function BackLink({ to, label }: { to: "/classroom" | "/classroom/labs"; label: string }) {
  return (
    <Link
      to={to}
      className={cn(
        FOCUS,
        "flex w-fit items-center gap-2 rounded-sm text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground",
      )}
    >
      <ArrowLeftIcon className="size-4" />
      {label}
    </Link>
  );
}
