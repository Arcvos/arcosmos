// The contact form's server function (routes/contact.tsx). The sending is in
// send-contact.ts, which only this handler calls, so the browser's build drops it.
import { createServerFn } from "@tanstack/react-start";
import { readContact } from "#/lib/contact";
import { sendContact } from "./send-contact";

/** Emails the visitor's message to the site's owner. Never throws for the visitor's input. */
export const sendContactMessage = createServerFn({ method: "POST" })
  .validator((input: unknown) => readContact(input))
  .handler(({ data }) => sendContact(data));
