import { Link, useRouter } from "@tanstack/react-router";
import { ChartColumnIcon, KeyRoundIcon, LogOutIcon } from "lucide-react";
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
import { authClient } from "#/lib/auth-client";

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

/** Signs out, then reloads the current page's data, which may have been the visitor's own. */
function useSignOut() {
  const router = useRouter();
  return async () => {
    await authClient.signOut();
    await router.invalidate();
  };
}

/** The header's account control: "Sign in", or the signed-in person's menu. */
export function AccountMenu() {
  const { data: session, isPending } = authClient.useSession();
  const signOut = useSignOut();

  if (isPending) return <span aria-hidden="true" className="hidden h-9 w-16 sm:inline-block" />;
  if (!session) {
    return (
      <Button
        asChild
        variant="ghost"
        size="lg"
        className="hidden px-3 text-foreground/80 hover:text-foreground sm:inline-flex"
      >
        <Link to="/sign-in">Sign in</Link>
      </Button>
    );
  }

  const { user } = session;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          className="hidden rounded-full sm:inline-flex"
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
          <span className="truncate font-medium text-foreground">{user.name}</span>
          <span className="truncate text-xs text-muted-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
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
        <DropdownMenuSeparator />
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

  if (isPending) return null;
  if (!session) {
    return (
      <SheetClose asChild>
        <Button asChild variant="outline" size="lg" className="h-11">
          <Link to="/sign-in">Sign in</Link>
        </Button>
      </SheetClose>
    );
  }
  return (
    <>
      <SheetClose asChild>
        <Button asChild variant="outline" size="lg" className="h-11">
          <Link to="/account">
            <ChartColumnIcon data-icon="inline-start" />
            Account and usage
          </Link>
        </Button>
      </SheetClose>
      <SheetClose asChild>
        <Button variant="ghost" size="lg" className="h-11" onClick={() => void signOut()}>
          <LogOutIcon data-icon="inline-start" />
          <span className="truncate">Sign out of {session.user.name || session.user.email}</span>
        </Button>
      </SheetClose>
    </>
  );
}
