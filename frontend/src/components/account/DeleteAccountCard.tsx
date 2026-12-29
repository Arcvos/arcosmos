// The end of the account page: deleting the account, for good.
//
// The button asks the API what would go (GET /account/deletion) and says so: keys, connected
// apps, and a professor's classes with how many students' answers. Then the person types their
// email address. Two things come before that, where they apply: canceling a plan Stripe still
// charges for, and signing in again after an hour, which comes back here with ?delete=true.
import { Link } from "@tanstack/react-router";
import { ExternalLinkIcon, LoaderCircleIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DeletionPlan, DeletionPreview } from "api/rpc";
import { formatCount, formatDate } from "#/components/account/format";
import { useBillingPortal } from "#/components/account/useBillingPortal";
import { SignInButtons } from "#/components/auth/SignInButtons";
import { Button } from "#/components/ui/button";
import { Card, CardTitle } from "#/components/ui/card";
import { Field, Input } from "#/components/ui/input";
import { LINK } from "#/components/ui/looks";
import { Message, Problem } from "#/components/ui/message";
import { List } from "#/components/ui/prose";
import { authClient } from "#/lib/auth-client";
import { deleteAccount, previewDeletion } from "#/server/account-deletion";

const UNREACHABLE = "Arcosmos couldn't be reached. Try again in a moment.";

const some = (n: number, one: string, many = `${one}s`) =>
  `${formatCount(n)} ${n === 1 ? one : many}`;

export function DeleteAccountCard({
  asked,
  onDeleted,
}: {
  /** Back from signing in again to delete it. */
  asked: boolean;
  onDeleted: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<DeletionPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function ask() {
    setLoading(true);
    setProblem(null);
    try {
      const answer = await previewDeletion();
      if (answer.data) setPreview(answer.data);
      else setProblem(answer.error.message);
    } catch {
      setProblem(UNREACHABLE);
    }
    setLoading(false);
  }

  useEffect(() => {
    if (!asked) return;
    card.current?.scrollIntoView({ block: "center" });
    void ask();
  }, [asked]);

  return (
    <Card ref={card} id="delete" className="scroll-mt-24">
      <CardTitle text="Deletes your keys, connected apps, classes and sign-in, for good.">
        Delete your account
      </CardTitle>
      {preview ? (
        <Deletion
          preview={preview}
          onAgain={ask}
          onCancel={() => setPreview(null)}
          onDeleted={onDeleted}
        />
      ) : (
        <div>
          <Button variant="danger" onClick={ask} disabled={loading}>
            {loading && <LoaderCircleIcon className="animate-spin" />}
            Delete account…
          </Button>
        </div>
      )}
      {problem && <Problem>{problem}</Problem>}
    </Card>
  );
}

function Deletion({
  preview,
  onAgain,
  onCancel,
  onDeleted,
}: {
  preview: DeletionPreview;
  /** Asks again what stands in the way. */
  onAgain: () => Promise<void>;
  onCancel: () => void;
  onDeleted: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Stripe knows of a plan our copy doesn't have yet.
  const [charging, setCharging] = useState(false);
  const matches = typed.trim().toLowerCase() === preview.email.toLowerCase();

  if (preview.blocked_by || charging) {
    return <PlanFirst plan={preview.blocked_by} onCancel={onCancel} />;
  }
  if (!preview.signed_in_recently) return <SignInFirst onCancel={onCancel} />;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!matches || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const answer = await deleteAccount({ data: { confirm: typed } });
      if (answer.data) {
        // The session is gone already. This clears its cookie, and the header's picture.
        await authClient.signOut().catch(() => {});
        onDeleted();
        return;
      }
      if (answer.error.code === "subscription_running") setCharging(true);
      else if (answer.error.code === "sign_in_again") await onAgain();
      else setProblem(answer.error.message);
    } catch {
      setProblem(UNREACHABLE);
    }
    setBusy(false);
  }

  return (
    <Message inset tone="error" title="This can't be undone">
      <p>These are deleted at once:</p>
      <WhatGoes preview={preview} />
      <p>
        The record of requests made with your keys is kept for up to three months (
        <Link to="/privacy" hash="retention" className={LINK}>
          privacy policy
        </Link>
        ). Signing in again later makes a new, empty account.
      </p>
      <form onSubmit={submit} className="flex w-full max-w-md flex-col gap-4 pt-2">
        <Field id="confirm-deletion" label={`Type ${preview.email} to confirm`}>
          <Input
            id="confirm-deletion"
            type="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby="confirm-deletion-note"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </Field>
        {problem && <Problem>{problem}</Problem>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="danger" size="lg" disabled={!matches || busy}>
            {busy && <LoaderCircleIcon className="animate-spin" />}
            Delete my account
          </Button>
          <Button
            variant="quiet"
            size="lg"
            type="button"
            autoFocus
            disabled={busy}
            onClick={onCancel}
          >
            Keep my account
          </Button>
        </div>
      </form>
    </Message>
  );
}

/** What goes with the account, in its own numbers. */
function WhatGoes({ preview }: { preview: DeletionPreview }) {
  const { keys, connections, classes, assignments, students, ending } = preview;
  return (
    <List>
      {keys > 0 && (
        <li>
          {some(keys, "API key")}. Anything still using {keys === 1 ? "it" : "them"} stops working.
        </li>
      )}
      {connections > 0 && (
        <li>{some(connections, "connected app")}, which can't use Arcosmos as you any more.</li>
      )}
      {classes > 0 && (
        <li>
          <strong className="font-semibold text-foreground">
            {some(classes, "class", "classes")} with {some(assignments, "assignment")}, and the
            answers of {some(students, "student")}.
          </strong>{" "}
          The links you gave students stop working. Save any results you need first.
        </li>
      )}
      {ending && (
        <li>
          What's left of your {ending.plan_name ?? "paid"} plan
          {ending.until && `, which is paid for until ${formatDate(ending.until)}`}. It ends now,
          and isn't refunded.
        </li>
      )}
      <li>Your usage counts, your sign-in, and every session: you're signed out everywhere.</li>
    </List>
  );
}

/** A plan Stripe may still charge for is canceled first. */
function PlanFirst({ plan, onCancel }: { plan: DeletionPlan | null; onCancel: () => void }) {
  const portal = useBillingPortal();
  const name = plan?.plan_name ? `your ${plan.plan_name} plan` : "your plan";
  return (
    <Message inset title="Cancel your plan first">
      {plan?.status === "past_due" || plan?.status === "unpaid" ? (
        <p>
          A payment for {name} failed and is still owed. Settle it in billing and cancel the plan,
          then come back to delete your account.
        </p>
      ) : (
        <p>
          Stripe is still charging for {name}
          {plan?.until && `, which renews on ${formatDate(plan.until)}`}. Cancel it in billing, then
          come back. You can delete your account as soon as it's canceled, without waiting for the
          plan to end.
        </p>
      )}
      {portal.problem && <Problem>{portal.problem}</Problem>}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button variant="main" onClick={portal.open} disabled={portal.opening}>
          {portal.opening ? "Opening billing…" : "Manage billing"}
          <ExternalLinkIcon />
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          Not now
        </Button>
      </div>
    </Message>
  );
}

/** A browser left signed in isn't enough to delete an account. */
function SignInFirst({ onCancel }: { onCancel: () => void }) {
  return (
    <Message inset title="Sign in again first">
      <p>
        You signed in more than an hour ago. To be sure it's you, sign in again. You'll come back
        here.
      </p>
      <div className="w-full max-w-sm pt-1">
        <SignInButtons callbackURL="/account?delete=true" />
      </div>
      <Button variant="quiet" onClick={onCancel}>
        Not now
      </Button>
    </Message>
  );
}
