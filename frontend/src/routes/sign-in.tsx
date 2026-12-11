import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon, CircleAlertIcon } from "lucide-react";
import { SignInButtons } from "#/components/auth/SignInButtons";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { authClient } from "#/lib/auth-client";
import { authorizeAgain, connectRequestOf } from "#/lib/oauth-request";

interface SignInSearch {
  /**
   * An app's signed request to connect to the account, when one sent the person here
   * (lib/oauth-request.ts). Kept first, as the API's redirect writes it.
   */
  oauth?: string;
  /** Where to go once signed in: a path on this site. */
  redirect?: string;
  /** Better Auth's code for a sign-in that failed, from the provider's callback. */
  error?: string;
}

/** Only a path on this site, never another origin (`//evil.example` is one). */
function safePath(value: unknown): string | undefined {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//")
    ? value
    : undefined;
}

// Better Auth's error codes a person can act on. Any other is shown with its code.
const ERRORS: Record<string, string> = {
  account_not_linked:
    "That email address already has an Arcosmos account, made with the other provider. Sign in with that one.",
  access_denied: "The provider didn't let Arcosmos sign you in. Nothing was shared.",
  state_mismatch: "The sign-in took too long or was started in another tab. Start again.",
  please_restart_the_process:
    "The sign-in took too long or was started in another tab. Start again.",
};

export const Route = createFileRoute("/sign-in")({
  validateSearch: (search: Record<string, unknown>): SignInSearch => ({
    oauth: typeof search.oauth === "string" ? search.oauth : undefined,
    redirect: safePath(search.redirect),
    error: typeof search.error === "string" ? search.error.slice(0, 100) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Sign in | Arcosmos" },
      {
        name: "description",
        content: "Sign in to Arcosmos with GitHub or Google to create API keys.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SignInPage,
});

function SignInPage() {
  const { oauth, redirect = "/api-keys", error } = Route.useSearch();
  const { data: session } = authClient.useSession();
  // An app is connecting: signing in carries on to asking whether to allow it.
  const connect = connectRequestOf(oauth);
  const next = connect ? authorizeAgain(connect) : redirect;

  return (
    <main className="relative isolate flex min-h-svh items-center pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />
      <div className="gutter mx-auto flex w-full max-w-sm flex-col gap-6 pt-12">
        <div className="flex flex-col gap-2 text-center">
          <h1 className="font-display text-[clamp(1.75rem,4vw,2.5rem)] leading-none font-black font-stretch-125% uppercase">
            Sign in
          </h1>
          <p className="text-sm text-muted-foreground">
            {connect
              ? "Sign in to connect an app to your Arcosmos account. You'll see what it asks for next, and choose whether to allow it. The first time, this makes your account."
              : "Sign in to create API keys and see what each one has been used for. The first time, this makes your account."}
          </p>
        </div>

        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>You're not signed in</AlertTitle>
            <AlertDescription>
              {ERRORS[error] ?? `Signing in didn't finish (${error}). Try again.`}
            </AlertDescription>
          </Alert>
        )}

        <Card className="gap-4 px-5 py-5">
          {/* An app that asks for a fresh sign-in gets one, even from someone signed in. */}
          {session && !connect?.signInAgain ? (
            <div className="flex flex-col gap-3 text-sm">
              <p>
                You're signed in as <span className="font-medium">{session.user.name}</span>{" "}
                <span className="text-muted-foreground">({session.user.email})</span>.
              </p>
              <Button asChild size="lg">
                {/* Any path on this site, so not a typed route link. */}
                <a href={next}>
                  Continue
                  <ArrowRightIcon data-icon="inline-end" />
                </a>
              </Button>
            </div>
          ) : (
            <SignInButtons callbackURL={next} oauthQuery={connect?.query} />
          )}
        </Card>

        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          Arcosmos asks GitHub or Google only for your name, email address and picture. The{" "}
          <Link to="/privacy" className="underline underline-offset-4 hover:text-foreground">
            privacy policy
          </Link>{" "}
          says what's kept, and for how long.
        </p>
      </div>
    </main>
  );
}
