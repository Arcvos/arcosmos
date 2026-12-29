import { useState } from "react";
import { openBillingPortal } from "#/server/billing";

/** Opens Stripe's billing portal, where a plan is changed or canceled: the browser goes there. */
export function useBillingPortal() {
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function open() {
    setOpening(true);
    setProblem(null);
    try {
      const page = await openBillingPortal();
      if (page.data) {
        window.location.assign(page.data.url);
        return;
      }
      setProblem(page.error.message);
    } catch {
      setProblem("The billing portal couldn't be opened. Try again.");
    }
    setOpening(false);
  }

  return { open, opening, problem };
}
