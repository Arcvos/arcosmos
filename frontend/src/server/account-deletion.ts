// Server functions for deleting the signed-in person's account: what would go, then deleting
// it. Each relays what the API's /account routes answer (api/src/account/), as `{ data }` or
// `{ error }`. The API holds the rules: the owner's session, a recent sign-in, the email
// address typed, and no plan still being charged for.
//
// No other site can have a visitor delete their account: TanStack Start refuses a server
// function's call from another origin (its CSRF middleware, on by default without a
// src/start.ts). The cookie's SameSite=Lax wouldn't do: the labs' host is the same site.
import { createServerFn } from "@tanstack/react-start";
import type { DeletionPreview } from "api/rpc";
import { deletionApi } from "./api";
import { sessionCookie } from "./session";

export type DeletionAnswer<T> =
  | { data: T; error?: undefined }
  | { error: { code: string; message: string }; data?: undefined };

const SIGNED_OUT = {
  error: {
    code: "sign_in_required",
    message: "You're signed out. Sign in to delete your account.",
  },
} as const;

/** An API answer's body, as it came. The API's error types aren't in its RPC types. */
async function relay<T>(
  request: Promise<{ json: () => Promise<unknown> }>,
): Promise<DeletionAnswer<T>> {
  return (await (await request).json()) as DeletionAnswer<T>;
}

/** What deleting the account would delete, and what stands in the way. */
export const previewDeletion = createServerFn({ method: "GET" }).handler(
  async (): Promise<DeletionAnswer<DeletionPreview>> => {
    const session = sessionCookie();
    if (!session) return SIGNED_OUT;
    return relay<DeletionPreview>(deletionApi({ session }).$get());
  },
);

/** Deletes the account for good. `confirm` is its email address, as the person typed it. */
export const deleteAccount = createServerFn({ method: "POST" })
  .validator((input: { confirm: string }) => ({ confirm: String(input.confirm) }))
  .handler(async ({ data }): Promise<DeletionAnswer<{ deleted: boolean }>> => {
    const session = sessionCookie();
    if (!session) return SIGNED_OUT;
    return relay<{ deleted: boolean }>(deletionApi({ session }).$post({ json: data }));
  });
