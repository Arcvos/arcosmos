import { useEffect, useState } from "react";
import { createFileRoute, useHydrated } from "@tanstack/react-router";
import { CircleCheckIcon, SendIcon } from "lucide-react";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Field, Input } from "#/components/ui/input";
import { Message } from "#/components/ui/message";
import { Textarea } from "#/components/ui/textarea";
import { authClient } from "#/lib/auth-client";
import {
  CONTACT_LIMITS,
  CONTACT_STARTS,
  type ContactAbout,
  type ContactField,
  type ContactMessage,
  contactProblems,
  isContactAbout,
  readContact,
} from "#/lib/contact";
import { pageHead, siteUrl } from "#/lib/site";
import { sendContactMessage } from "#/server/contact";

export const Route = createFileRoute("/contact")({
  validateSearch: (search: Record<string, unknown>): { about?: ContactAbout } =>
    isContactAbout(search.about) ? { about: search.about } : {},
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
  const { about } = Route.useSearch();
  const [form, setForm] = useState<ContactMessage>({
    ...EMPTY,
    ...(about && CONTACT_STARTS[about]),
  });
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
    <ContentPage width="narrow">
      <div className="flex flex-col gap-8">
        <PageHeading title="Contact" align="center">
          <p>
            Questions, ideas, bug reports, or a value that looks wrong: write here. The reply comes
            to the address you give.
          </p>
        </PageHeading>

        {status.state === "sent" ? (
          <Card className="items-center py-10 text-center">
            <CircleCheckIcon className="size-10 text-nebula-soft" aria-hidden="true" />
            <div className="flex flex-col gap-1.5">
              <h2 className="text-lg font-semibold">Message sent</h2>
              <p className="text-muted-foreground">
                Thanks for writing. The reply will come to{" "}
                <span className="font-semibold text-foreground">{status.email}</span>.
              </p>
            </div>
            <Button variant="plain" onClick={() => setStatus({ state: "editing" })}>
              Write another
            </Button>
          </Card>
        ) : (
          <Card>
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
                <Message inset tone="error" title="Not sent">
                  <p>{status.message}</p>
                </Message>
              )}

              <Button
                variant="main"
                type="submit"
                size="lg"
                className="self-end"
                disabled={!hydrated || status.state === "sending"}
              >
                {status.state === "sending" ? "Sending…" : "Send message"}
                <SendIcon />
              </Button>
            </form>
          </Card>
        )}
      </div>
    </ContentPage>
  );
}
