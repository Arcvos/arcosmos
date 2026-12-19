import { useState } from "react";
import { useRouter } from "@tanstack/react-router";
import type { Answer } from "#/server/classroom";

/**
 * A change a professor makes, as a button or a form runs it: whether it's under way, and why
 * it didn't go. Once it has, the page's data is read again.
 */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  /**
   * What the change gave, or null where it failed, which `problem` then says. `after` comes
   * before the page's data is read again: a page whose subject was deleted leaves first.
   */
  async function run<T>(
    change: () => Promise<Answer<T>>,
    after?: () => Promise<void>,
  ): Promise<T | null> {
    setBusy(true);
    setProblem(null);
    try {
      const answer = await change();
      if (answer.error) {
        setProblem(answer.error.message);
        return null;
      }
      await after?.();
      await router.invalidate();
      return answer.data;
    } catch (err) {
      console.error(err);
      setProblem("That didn't go through. Check your connection, and try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { busy, problem, run, forget: () => setProblem(null) };
}
