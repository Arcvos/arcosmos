import { useState } from "react";
import { LoaderCircleIcon } from "lucide-react";
import { GitHubMark } from "#/components/brand/GitHubMark";
import { Button } from "#/components/ui/button";
import { authClient, type Provider } from "#/lib/auth-client";
import { withRequest } from "#/lib/oauth-request";

const PROVIDERS: { id: Provider; label: string; Logo: () => React.ReactElement }[] = [
  { id: "github", label: "Continue with GitHub", Logo: GitHubMark },
  { id: "google", label: "Continue with Google", Logo: GoogleLogo },
];

/**
 * Signing in with Google or GitHub. Better Auth answers with the provider's page, and the
 * browser goes there; the provider sends it back to `callbackURL` on this site, signed in.
 * A failed sign-in comes back to /sign-in with `?error=`.
 *
 * While an app is connecting (`oauthQuery`, its signed request: lib/oauth-request.ts), the
 * request goes along, and once signed in the API carries on with it, to the page that asks
 * whether to allow the app, instead of to `callbackURL`.
 */
export function SignInButtons({
  callbackURL = "/api-keys",
  oauthQuery,
}: {
  callbackURL?: string;
  oauthQuery?: string;
}) {
  const [pending, setPending] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signIn(provider: Provider) {
    setPending(provider);
    setError(null);
    try {
      const { error } = await authClient.signIn.social({
        provider,
        callbackURL,
        errorCallbackURL: oauthQuery
          ? withRequest("/sign-in", oauthQuery)
          : `/sign-in?redirect=${encodeURIComponent(callbackURL)}`,
        // Merged into the request's body, where the API's OAuth provider looks for it.
        ...(oauthQuery && { fetchOptions: { body: { oauth_query: oauthQuery } } }),
      });
      // On success the browser is already leaving for the provider.
      if (!error) return;
      setError(
        (error as { error?: string }).error === "invalid_signature"
          ? "This request to connect an app has expired. Start connecting again from the app."
          : error.status === 404 || error.status === 503
            ? "Signing in with this provider isn't available right now."
            : (error.message ?? "Signing in didn't start. Try again."),
      );
    } catch {
      setError("Arcosmos couldn't be reached. Try again in a moment.");
    }
    setPending(null);
  }

  return (
    <div className="flex flex-col gap-2">
      {PROVIDERS.map(({ id, label, Logo }) => (
        <Button
          key={id}
          type="button"
          variant="outline"
          size="lg"
          className="h-11 justify-center gap-3"
          disabled={pending !== null}
          onClick={() => signIn(id)}
        >
          {pending === id ? <LoaderCircleIcon className="animate-spin" /> : <Logo />}
          {label}
        </Button>
      ))}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="size-4.5">
      <path
        fill="#FFC107"
        d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"
      />
      <path
        fill="#FF3D00"
        d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"
      />
    </svg>
  );
}
