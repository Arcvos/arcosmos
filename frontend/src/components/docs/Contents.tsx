// The contents beside a docs page (the API reference's and the guides'), so the two read as
// one section of the site: a switch between them at the top, then groups whose headings are
// in the site's purple and whose links hang off a guide line, the current one marked on it
// (`data-current`).
import { Link } from "@tanstack/react-router";

export const CONTENTS_HEADING =
  "text-xs font-semibold tracking-[0.16em] text-nebula-soft uppercase transition-colors hover:text-foreground";

export const CONTENTS_LIST = "flex flex-col border-l border-border";

export const CONTENTS_LINK =
  "-ml-px block border-l-2 border-transparent py-1.5 pl-4 leading-snug text-foreground/65 transition-colors hover:border-foreground/30 hover:text-foreground data-current:border-nebula data-current:font-medium data-current:text-foreground";

const SWITCH_LINK =
  "flex-auto rounded-md px-3 py-1.5 text-center text-[13px] whitespace-nowrap font-medium text-foreground/60 transition-colors hover:text-foreground data-current:bg-nebula/25 data-current:text-foreground";

/** The docs' two parts, the one shown marked. */
export function DocsSwitch({ current }: { current: "reference" | "guides" }) {
  return (
    <div className="flex gap-1 rounded-lg border border-border bg-card p-1">
      <Link
        to="/docs/api"
        data-current={current === "reference" ? "" : undefined}
        className={SWITCH_LINK}
      >
        API reference
      </Link>
      <Link
        to="/docs/guides"
        data-current={current === "guides" ? "" : undefined}
        className={SWITCH_LINK}
      >
        Guides
      </Link>
    </div>
  );
}
