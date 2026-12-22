import { useEffect, useState } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { ChartColumnIcon, GraduationCapIcon, KeyRoundIcon, LogOutIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "#/components/ui/avatar";
import { Button } from "#/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { SheetClose } from "#/components/ui/sheet";
import { cn } from "cn";
import { authClient } from "#/lib/auth-client";
import { isInstructor } from "#/server/instructor";
import { useOnLabsHost } from "./host";

// Who is signed in, for the header. The session is read in the browser after the page
// loads (authClient.useSession), so pages stay cacheable and the server reads no session
// to render them. Until it is known, the control keeps its place but shows nothing.

type SessionUser = { name: string; email: string; image?: string | null };

function initials(user: SessionUser) {
  const words = (user.name || user.email).trim().split(/\s+/);
  return words
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * What the API said of each signed-in person, by user id, kept for the page's life and shared
 * by the header's two menus. A failure isn't kept: the next menu to mount asks again.
 */
const instructors = new Map<string, Promise<boolean | null>>();

/**
 * Whether the signed-in person is an instructor, so the menu offers them the dashboard
 * (/classroom). False until the API says so: the item appears, it never goes.
 */
function useInstructor(userId: string | undefined) {
  const [known, setKnown] = useState<{ userId: string; instructor: boolean } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let current = true;
    let asked = instructors.get(userId);
    if (!asked) {
      asked = isInstructor().catch(() => null);
      instructors.set(userId, asked);
    }
    const pending = asked;
    void pending.then((instructor) => {
      if (instructor === null && instructors.get(userId) === pending) instructors.delete(userId);
      if (current) setKnown({ userId, instructor: instructor === true });
    });
    return () => {
      current = false;
    };
  }, [userId]);
  return known !== null && known.userId === userId && known.instructor;
}

/** Signs out, then reloads the current page's data, which may have been the visitor's own. */
function useSignOut() {
  const router = useRouter();
  return async () => {
    await authClient.signOut();
    await router.invalidate();
  };
}

/**
 * The header's account control: "Sign in", or the signed-in person's menu. Not on a phone, whose
 * menu has it (MobileAccountButton), unless `onPhone`: for a header with no such menu. On the
 * labs' host (lib/hosts.ts), whose sign-in is its own, the menu has only the classes: an
 * account's usage and keys are the site's, where the person may not be signed in.
 */
export function AccountMenu({ onPhone = false }: { onPhone?: boolean }) {
  const shown = onPhone ? "inline-flex" : "hidden sm:inline-flex";
  const { data: session, isPending } = authClient.useSession();
  const signOut = useSignOut();
  const instructor = useInstructor(session?.user.id);
  const labs = useOnLabsHost();

  // That header is a signed-in person's, so the place kept is their picture's.
  if (isPending) {
    return <span aria-hidden="true" className={cn(shown, "h-10", onPhone ? "w-10" : "w-16")} />;
  }
  if (!session) {
    return (
      <Button asChild variant="quiet" className={cn(shown, "px-3")}>
        <Link to="/sign-in">Sign in</Link>
      </Button>
    );
  }

  const { user } = session;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="quiet"
          size="icon"
          className={cn(shown, "rounded-full")}
          aria-label={`Account: ${user.name || user.email}`}
        >
          <Avatar>
            {user.image && <AvatarImage src={user.image} alt="" />}
            <AvatarFallback className="text-xs">{initials(user)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex flex-col gap-0.5 font-normal">
          <span className="truncate font-semibold text-foreground">{user.name}</span>
          <span className="truncate text-xs text-muted-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {instructor && (
          <DropdownMenuItem asChild>
            <Link to="/classroom">
              <GraduationCapIcon />
              Your classes
            </Link>
          </DropdownMenuItem>
        )}
        {!labs && (
          <>
            <DropdownMenuItem asChild>
              <Link to="/account">
                <ChartColumnIcon />
                Account and usage
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/api-keys">
                <KeyRoundIcon />
                API keys
              </Link>
            </DropdownMenuItem>
          </>
        )}
        {(instructor || !labs) && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOutIcon />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The same, for the phone menu's footer: full-width buttons that also close the menu. */
export function MobileAccountButton() {
  const { data: session, isPending } = authClient.useSession();
  const signOut = useSignOut();
  const instructor = useInstructor(session?.user.id);
  const labs = useOnLabsHost();

  if (isPending) return null;
  if (!session) {
    return (
      <SheetClose asChild>
        <Button asChild variant="plain" size="lg">
          <Link to="/sign-in">Sign in</Link>
        </Button>
      </SheetClose>
    );
  }
  return (
    <>
      {instructor && (
        <SheetClose asChild>
          <Button asChild variant="plain" size="lg">
            <Link to="/classroom">
              <GraduationCapIcon />
              Your classes
            </Link>
          </Button>
        </SheetClose>
      )}
      {!labs && (
        <SheetClose asChild>
          <Button asChild variant="plain" size="lg">
            <Link to="/account">
              <ChartColumnIcon />
              Account and usage
            </Link>
          </Button>
        </SheetClose>
      )}
      <SheetClose asChild>
        <Button variant="quiet" size="lg" onClick={() => void signOut()}>
          <LogOutIcon />
          <span className="truncate">Sign out of {session.user.name || session.user.email}</span>
        </Button>
      </SheetClose>
    </>
  );
}
