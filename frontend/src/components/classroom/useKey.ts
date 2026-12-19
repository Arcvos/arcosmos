import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { printHtml, reportDate, reportHtml } from "#/components/labs/report";
import { activityOf, reportSource, type Lab } from "#/lib/labs";
import { labKey } from "#/server/labs";

/**
 * Prints the instructor's key to one of a lab's activities, or sends someone signed out to
 * sign in and come back to `from`.
 */
export function useKey(from: string) {
  const navigate = useNavigate();
  /** The activity whose key is on its way. */
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ code: string; message: string } | null>(null);

  async function open(lab: Lab, id: string) {
    const activity = activityOf(lab, id);
    if (!activity) return;
    setBusy(id);
    setProblem(null);
    try {
      const result = await labKey({ data: { lab: lab.id, activity: id } });
      if (result.error) {
        if (result.error.code === "sign_in_required") {
          void navigate({ to: "/sign-in", search: { redirect: from } });
        } else {
          setProblem(result.error);
        }
        return;
      }
      printHtml(
        reportHtml({
          activity,
          source: reportSource(lab, activity),
          keys: result.data.keys,
          date: reportDate(),
        }),
      );
    } catch (err) {
      console.error(err);
      setProblem({
        code: "failed",
        message: "The key couldn't be loaded. Try again in a moment.",
      });
    } finally {
      setBusy(null);
    }
  }

  return { busy, problem, open };
}
