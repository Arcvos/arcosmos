import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { useOnLabsHost } from "#/components/layout/host";
import { FOCUS } from "#/components/ui/looks";
import { Wordmark } from "./Wordmark";

/**
 * The wordmark in a header, a link to the home page. Plain violet: the starfield is the hero's.
 * On the labs' host (lib/hosts.ts) it names the labs, and leads to their home.
 */
export function HomeLink() {
  const labs = useOnLabsHost();
  return (
    <Link
      to={labs ? "/labs" : "/"}
      aria-label={labs ? "Arcosmos Labs home" : "Arcosmos home"}
      className={cn(FOCUS, "flex shrink-0 items-center gap-2.5 rounded-sm py-2")}
    >
      <Wordmark />
      {labs && <span className="text-sm font-semibold text-muted-foreground">Labs</span>}
    </Link>
  );
}
