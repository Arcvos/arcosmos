// Whether the signed-in visitor is an instructor, for the account menu, which offers the
// professors' dashboard (/classroom) to instructors alone. A module of its own, not
// server/classroom.ts: the header is on every page, and imports nothing it doesn't need.
import { createServerFn } from "@tanstack/react-start";
import type { InstructorStatus } from "api/rpc";
import { classroomApi } from "./api";
import { sessionCookie } from "./session";

/**
 * True for an approved instructor, false for anyone else or anyone signed out, and null when
 * the API couldn't say: the menu leaves the dashboard out, and asks again later.
 */
export const isInstructor = createServerFn({ method: "GET" }).handler(async () => {
  const session = sessionCookie();
  if (!session) return false;
  try {
    const response = await classroomApi({ session }).instructor.$get();
    // A session that has ended since the browser read it.
    if (response.status === 401) return false;
    if (!response.ok) return null;
    const { data } = (await response.json()) as { data: InstructorStatus };
    return data.instructor !== null;
  } catch {
    return null;
  }
});
