import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import { SignInButtons } from "#/components/auth/SignInButtons";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { useOnLabsHost } from "#/components/layout/host";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { FINE_PRINT } from "#/components/ui/facts";
import { LINK } from "#/components/ui/looks";
import { Message } from "#/components/ui/message";
import { authClient } from "#/lib/auth-client";
import { authorizeAgain, connectRequestOf } from "#/lib/oauth-request";

interface SignInSearch {
  /**
   * An app's signed request to connect to the account, when one sent the person here
   * (lib/oauth-request.ts). Kept first, as the API's redirect writes it.
   */
  oauth?: string;
  /**
   * Where to go once signed in: a path on this host. The labs' host has a sign-in of its own
   * (lib/hosts.ts), which goes back to the classes by default; the site's to the API keys.
   */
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
        content: "Sign in to Arcosmos with GitHub or Google.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SignInPage,
});

function SignInPage() {
  const labs = useOnLabsHost();
  const { oauth, redirect = labs ? "/classroom" : "/api-keys", error } = Route.useSearch();
  const { data: session } = authClient.useSession();
  // An app is connecting: signing in carries on to asking whether to allow it.
  const connect = connectRequestOf(oauth);
  const next = connect ? authorizeAgain(connect) : redirect;
  const teaching = labs || /^\/(classroom|labs)(\/|\?|$)/.test(redirect);

  return (
    <ContentPage width="narrow">
      <div className="flex flex-col gap-6">
        <PageHeading title="Sign in" align="center">
          <p>
            {connect
              ? "Sign in to connect an app to your Arcosmos account. You'll see what it asks for next, and choose whether to allow it. The first time, this makes your account."
              : teaching
                ? "Sign in to open your classes, their results and the labs' answer keys. The first time, this makes your account."
                : "Sign in to create API keys and see what each one has been used for. The first time, this makes your account."}
          </p>
        </PageHeading>

        {error && (
          <Message tone="error" title="You're not signed in">
            <p>{ERRORS[error] ?? `Signing in didn't finish (${error}). Try again.`}</p>
          </Message>
        )}

        <Card>
          {/* An app that asks for a fresh sign-in gets one, even from someone signed in. */}
          {session && !connect?.signInAgain ? (
            <div className="flex flex-col gap-3 text-sm">
              <p>
                You're signed in as <span className="font-semibold">{session.user.name}</span>{" "}
                <span className="text-muted-foreground">({session.user.email})</span>.
              </p>
              <Button variant="main" asChild size="lg">
                {/* Any path on this site, so not a typed route link. */}
                <a href={next}>
                  Continue
                  <ArrowRightIcon />
                </a>
              </Button>
            </div>
          ) : (
            <SignInButtons callbackURL={next} oauthQuery={connect?.query} />
          )}
        </Card>

        <p className={cn(FINE_PRINT, "text-center")}>
          Arcosmos asks GitHub or Google only for your name, email address and picture. The{" "}
          <Link to="/privacy" className={LINK}>
            privacy policy
          </Link>{" "}
          says what's kept, and for how long.
        </p>
      </div>
    </ContentPage>
  );
}
