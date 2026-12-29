// Emails a message from the contact form (routes/contact.tsx) to the site's owner, with the
// visitor's address as Reply-To, so answering is a plain reply.
//
// The site's own Worker sends it, through Email Service's send_email binding (CONTACT_EMAIL
// in wrangler.jsonc), as the monitor sends its alerts. The API isn't involved: a message
// isn't data, and every API route needs a key.
//
// It goes to the secret CONTACT_TO, a verified destination address of the Cloudflare
// account, which costs nothing to send to and stays out of this public repo. Nothing is
// ever sent to the visitor's address, so the form can't be used to mail anyone else.
import "@tanstack/react-start/server-only";
import { getRequestHeader } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { type ContactMessage, type ContactResult, contactProblems } from "#/lib/contact";
import { visitorKey } from "#/lib/visitor-key";

/** The sender: an address on arcosmos.space, the domain onboarded to Email Sending. */
const FROM = { email: "contact@arcosmos.space", name: "Arcosmos contact form" };

/** Put before each subject, so the messages are easy to filter. */
const SUBJECT_PREFIX = "[Arcosmos contact]";

const NOT_SET_UP: ContactResult = {
  ok: false,
  code: "not_set_up",
  message: "The contact form can't send messages right now. Try again later.",
};

/** Sends `m`, already read by `readContact`. */
export async function sendContact(m: ContactMessage): Promise<ContactResult> {
  // The honeypot: only a bot fills it. Answer as if it went, so it learns nothing.
  if (m.website) return { ok: true };

  const problem = Object.values(contactProblems(m))[0];
  if (problem) return { ok: false, code: "invalid", message: problem };

  const to = process.env.CONTACT_TO;
  if (!env.CONTACT_EMAIL || !to) {
    console.error(
      "contact: not set up (the send_email binding CONTACT_EMAIL and the secret CONTACT_TO); nothing sent",
    );
    return NOT_SET_UP;
  }

  // Per visitor address, after the checks, so only messages that would go count. Locally
  // there's no address, and every visitor shares one bucket.
  const visitor = visitorKey(getRequestHeader("cf-connecting-ip") ?? "local");
  if (env.RL_CONTACT) {
    const { success } = await env.RL_CONTACT.limit({ key: visitor });
    if (!success) {
      return {
        ok: false,
        code: "rate_limited",
        message: "That's a lot of messages at once. Wait a minute, then send it again.",
      };
    }
  }

  try {
    await env.CONTACT_EMAIL.send({
      from: FROM,
      to,
      replyTo: m.email,
      subject: `${SUBJECT_PREFIX} ${m.subject}`,
      text: emailText(m, getRequestHeader("cf-ipcountry")),
    });
  } catch (err) {
    console.error("contact: could not send the message", err);
    return {
      ok: false,
      code: "send_failed",
      message: "The message couldn't be sent. Try again in a few minutes.",
    };
  }
  return { ok: true };
}

/** The email's body: the message as written, then who sent it and when. */
function emailText(m: ContactMessage, country: string | undefined) {
  const facts = [
    `From: ${m.email} (reply to this email to answer)`,
    `Sent: ${new Date().toISOString()}, from arcosmos.space/contact`,
    // Cloudflare's guess at the visitor's country, for telling spam apart. XX and T1 (Tor)
    // mean it doesn't know.
    ...(country ? [`Country: ${country}`] : []),
  ];
  // "-- " is the signature line mail clients recognise, and fold away in a reply.
  return `${m.message}\n\n-- \n${facts.join("\n")}\n`;
}
