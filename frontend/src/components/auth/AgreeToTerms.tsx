import { Link } from "@tanstack/react-router";
import { FINE_PRINT } from "#/components/ui/facts";
import { LINK } from "#/components/ui/looks";
import { cn } from "cn";

/** Said under the sign-in buttons: signing in is how a person agrees to the terms (/terms). */
export function AgreeToTerms() {
  return (
    <p className={cn(FINE_PRINT, "text-center")}>
      By signing in, you agree to the{" "}
      <Link to="/terms" className={LINK}>
        terms of service
      </Link>
      .
    </p>
  );
}
