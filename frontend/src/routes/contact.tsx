import { useEffect, useState } from "react";
import { createFileRoute, useHydrated } from "@tanstack/react-router";
import { CircleAlertIcon, CircleCheckIcon, SendIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { Card, CardContent } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Textarea } from "#/components/ui/textarea";
import { authClient } from "#/lib/auth-client";
import {
  CONTACT_LIMITS,
  type ContactField,
  type ContactMessage,
  contactProblems,
  readContact,
} from "#/lib/contact";
import { pageHead, siteUrl } from "#/lib/site";
import { sendContactMessage } from "#/server/contact";

export const Route = createFileRoute("/contact")({
  head: () =>
    pageHead({
      title: "Contact | Arcosmos",
      description:
        "Questions, comments, bug reports or a value that looks wrong: write to Arcosmos, and the reply comes to your email.",
      canonical: siteUrl("/contact"),
    }),
  component: ContactPage,
});

const EMPTY: ContactMessage = { email: "", subject: "", message: "", website: "" };

type Status =
  | { state: "editing" }
  | { state: "sending" }
  | { state: "sent"; email: string }
  | { state: "failed"; message: string };

function ContactPage() {
  const [form, setForm] = useState<ContactMessage>(EMPTY);
  const [status, setStatus] = useState<Status>({ state: "editing" });
  // Shown once the visitor has tried to send, not while they're still typing.
  const [problems, setProblems] = useState<Partial<Record<ContactField, string>>>({});
  // The form sends through a server function, so it can't send before the page hydrates.
  const hydrated = useHydrated();

  // Someone signed in starts with their account's address, which they can change.
  const { data: session } = authClient.useSession();
  const accountEmail = session?.user.email;
  useEffect(() => {
    if (accountEmail) setForm((f) => (f.email ? f : { ...f, email: accountEmail }));
  }, [accountEmail]);

  const set = (field: keyof ContactMessage) => (value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    if (field in problems) {
      setProblems((p) => {
        const next = { ...p };
        delete next[field as ContactField];
        return next;
      });
    }
  };

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = readContact(form);
    const found = contactProblems(message);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setStatus({ state: "sending" });
    try {
      const result = await sendContactMessage({ data: message });
      if (result.ok) {
        setStatus({ state: "sent", email: message.email });
        setForm((f) => ({ ...f, subject: "", message: "" }));
      } else {
        setStatus({ state: "failed", message: result.message });
      }
    } catch {
      setStatus({
        state: "failed",
        message: "The message couldn't be sent. Check your connection and try again.",
      });
    }
  }

  return (
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />
      <div className="gutter mx-auto flex w-full max-w-xl flex-col gap-8 pt-[clamp(3rem,10svh,6rem)]">
        <div className="flex flex-col gap-3 text-center">
          <h1 className="font-display text-[clamp(2rem,5vw,3rem)] leading-none font-black font-stretch-125% uppercase">
            Contact
          </h1>
          <p className="text-lg leading-relaxed text-balance text-foreground/85">
            Questions, ideas, bug reports, or a value that looks wrong: write here. The reply comes
            to the address you give.
          </p>
        </div>

        {status.state === "sent" ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-4 py-6 text-center">
              <CircleCheckIcon className="size-10 text-nebula-soft" aria-hidden="true" />
              <div className="flex flex-col gap-1.5">
                <h2 className="text-lg font-semibold">Message sent</h2>
                <p className="text-muted-foreground">
                  Thanks for writing. The reply will come to{" "}
                  <span className="font-medium text-foreground">{status.email}</span>.
                </p>
              </div>
              <Button variant="outline" onClick={() => setStatus({ state: "editing" })}>
                Write another
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent>
              <form
                method="post"
                noValidate
                onSubmit={submit}
                className="relative flex flex-col gap-5"
              >
                <Field
                  id="contact-email"
                  label="Your email"
                  hint="Only used to reply to you."
                  problem={problems.email}
                >
                  <Input
                    id="contact-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={CONTACT_LIMITS.email}
                    placeholder="you@example.com"
                    value={form.email}
                    onChange={(e) => set("email")(e.target.value)}
                    aria-invalid={problems.email ? true : undefined}
                    aria-describedby="contact-email-note"
                    className="h-10"
                  />
                </Field>

                <Field id="contact-subject" label="Subject" problem={problems.subject}>
                  <Input
                    id="contact-subject"
                    name="subject"
                    required
                    maxLength={CONTACT_LIMITS.subject}
                    value={form.subject}
                    onChange={(e) => set("subject")(e.target.value)}
                    aria-invalid={problems.subject ? true : undefined}
                    aria-describedby="contact-subject-note"
                    className="h-10"
                  />
                </Field>

                <Field
                  id="contact-message"
                  label="Message"
                  hint={`${form.message.length.toLocaleString("en-US")} / ${CONTACT_LIMITS.message.toLocaleString("en-US")}`}
                  problem={problems.message}
                >
                  <Textarea
                    id="contact-message"
                    name="message"
                    required
                    maxLength={CONTACT_LIMITS.message}
                    value={form.message}
                    onChange={(e) => set("message")(e.target.value)}
                    aria-invalid={problems.message ? true : undefined}
                    aria-describedby="contact-message-note"
                    className="max-h-[60svh] min-h-48"
                  />
                </Field>

                {/* The honeypot (ContactMessage.website): off screen, out of the tab order
                    and hidden from screen readers, so only a bot fills it. */}
                <div aria-hidden="true" className="absolute left-[-9999px] size-px overflow-hidden">
                  <label>
                    Website
                    <input
                      name="website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={form.website}
                      onChange={(e) => set("website")(e.target.value)}
                    />
                  </label>
                </div>

                {status.state === "failed" && (
                  <Alert variant="destructive">
                    <CircleAlertIcon />
                    <AlertTitle>Not sent</AlertTitle>
                    <AlertDescription>{status.message}</AlertDescription>
                  </Alert>
                )}

                <Button
                  type="submit"
                  size="lg"
                  className="h-11 self-end px-5"
                  disabled={!hydrated || status.state === "sending"}
                >
                  {status.state === "sending" ? "Sending…" : "Send message"}
                  <SendIcon data-icon="inline-end" />
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}

/** A labelled field, with a hint on the right of its label and its problem under it. */
function Field({
  id,
  label,
  hint,
  problem,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  problem?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
      <p
        id={`${id}-note`}
        role={problem ? "alert" : undefined}
        className="text-sm text-destructive empty:hidden"
      >
        {problem}
      </p>
    </div>
  );
}
