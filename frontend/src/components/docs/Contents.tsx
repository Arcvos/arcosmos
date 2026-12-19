// The contents beside a docs page (the API reference's and the guides'), so the two read as
// one section of the site: a switch between them at the top, then groups whose headings are
// plain and whose links hang off a guide line, the current one marked on it
// (`data-current`).
import { Link } from "@tanstack/react-router";
import { SEGMENTS, segment } from "#/components/ui/controls";

export const CONTENTS_HEADING =
  "text-sm font-semibold text-foreground transition-colors hover:text-nebula-soft";

export const CONTENTS_LIST = "flex flex-col border-l";

export const CONTENTS_LINK =
  "-ml-px block border-l-2 border-transparent py-1.5 pl-4 leading-snug text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground data-current:border-nebula data-current:font-semibold data-current:text-foreground";

/** The docs' two parts, the one shown marked. */
export function DocsSwitch({ current }: { current: "reference" | "guides" }) {
  return (
    <div className={SEGMENTS}>
      <Link to="/docs/api" className={segment(current === "reference")}>
        API reference
      </Link>
      <Link to="/docs/guides" className={segment(current === "guides")}>
        Guides
      </Link>
    </div>
  );
}
