import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { FOCUS } from "#/components/ui/looks";
import { Wordmark } from "./Wordmark";

/** The wordmark in a header, a link to the home page. Plain violet: the starfield is the hero's. */
export function HomeLink() {
  return (
    <Link to="/" aria-label="Arcosmos home" className={cn(FOCUS, "shrink-0 rounded-sm py-2")}>
      <Wordmark />
    </Link>
  );
}
