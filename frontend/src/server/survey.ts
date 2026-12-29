// Server functions for the one question asked at an account's first key: how did you find
// Arcosmos? (api/src/survey/). Nothing waits on them: where one fails, there is no question.
//
// Both are POSTs, which a cross-site page can't make with the visitor's cookies (they are
// SameSite=Lax).
import { createServerFn } from "@tanstack/react-start";
import type { FoundAnswer, FoundIn, FoundQuestion } from "api/rpc";
import { surveyApi } from "./api";
import { sessionCookie } from "./session";

/** Whether to ask the signed-in visitor, who has just made a key. */
export const asksHowFound = createServerFn({ method: "POST" }).handler(
  async (): Promise<boolean> => {
    const session = sessionCookie();
    if (!session) return false;
    const res = await surveyApi({ session }).found.$get();
    if (!res.ok) return false;
    const { data } = (await res.json()) as { data: FoundQuestion };
    return data.ask;
  },
);

/** Keeps their answer, or, with a null source, that they skipped it. Whether it was kept. */
export const answerHowFound = createServerFn({ method: "POST" })
  .validator((input: FoundAnswer): FoundAnswer => ({
    // The API checks both against its own list and length.
    source: input.source === null ? null : (String(input.source) as FoundIn),
    ...(typeof input.detail === "string" ? { detail: input.detail } : {}),
  }))
  .handler(async ({ data }): Promise<boolean> => {
    const session = sessionCookie();
    if (!session) return false;
    return (await surveyApi({ session }).found.$post({ json: data })).ok;
  });
