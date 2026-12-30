// The contact form's fields and their rules, shared by the page (routes/contact.tsx), which
// checks them before sending, and the server (server/send-contact.ts), which checks them
// again before anything is emailed.

/** The most characters each field takes. An address can't be longer than 254. */
export const CONTACT_LIMITS = { email: 254, subject: 150, message: 10_000 } as const;

export interface ContactMessage {
  /** Where the reply goes: the email's Reply-To. */
  email: string;
  subject: string;
  message: string;
  /**
   * A field people never see (the honeypot). Only a bot filling every field fills it, and
   * then the message is dropped as if it had been sent.
   */
  website: string;
}

/**
 * What a link to the form can start it with (`/contact?about=pilot`): the subject, and what
 * the reply needs to know.
 */
export const CONTACT_STARTS = {
  pilot: {
    subject: "Pilot the labs",
    message: [
      "Name:",
      "School:",
      "Course, and about how many students:",
      "Textbook:",
      "When you teach stars or exoplanets:",
      "How you run labs (in a lab room, as homework, online):",
      "",
    ].join("\n"),
  },
} as const;

export type ContactAbout = keyof typeof CONTACT_STARTS;

export const isContactAbout = (value: unknown): value is ContactAbout =>
  typeof value === "string" && Object.hasOwn(CONTACT_STARTS, value);

export type ContactField = "email" | "subject" | "message";

/** What the server answers. `message` is written for the visitor. */
export type ContactResult =
  | { ok: true }
  | { ok: false; code: "invalid" | "rate_limited" | "not_set_up" | "send_failed"; message: string };

/**
 * An address's shape only: something, an @, and a domain with a dot. Whether it's real shows
 * when the reply is sent.
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The message as sent: each field a string, trimmed, the subject on one line (a line break
 * in a subject would start a new header), and line endings as `\n`.
 */
export function readContact(input: unknown): ContactMessage {
  const value = (input ?? {}) as Record<string, unknown>;
  const text = (key: keyof ContactMessage) =>
    typeof value[key] === "string" ? (value[key] as string) : "";
  return {
    email: text("email").trim(),
    subject: text("subject").replace(/\s+/g, " ").trim(),
    message: text("message").replace(/\r\n?/g, "\n").trim(),
    website: text("website").trim(),
  };
}

/** What's wrong with each field, empty when nothing is. Read it after `readContact`. */
export function contactProblems(m: ContactMessage): Partial<Record<ContactField, string>> {
  const problems: Partial<Record<ContactField, string>> = {};
  if (!m.email) problems.email = "Enter your email address, so a reply can reach you.";
  else if (m.email.length > CONTACT_LIMITS.email || !EMAIL.test(m.email))
    problems.email = "That doesn't look like an email address.";
  if (!m.subject) problems.subject = "Enter a subject.";
  else if (m.subject.length > CONTACT_LIMITS.subject)
    problems.subject = `Keep the subject under ${CONTACT_LIMITS.subject} characters.`;
  if (!m.message) problems.message = "Write a message.";
  else if (m.message.length > CONTACT_LIMITS.message)
    problems.message = `Keep the message under ${CONTACT_LIMITS.message.toLocaleString("en-US")} characters.`;
  return problems;
}
