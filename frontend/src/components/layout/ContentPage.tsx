// An ordinary page of the site: everything that isn't an app with a drawing (viewport/), an app
// without one (AppLayout.tsx) or a lab (labs/shell/). Under the fixed header: its heading, then
// its sections, then cards, tables and text in them. One column, as wide as what it holds reads
// best, or two with a list of contents beside it.
import { cn } from "cn";
import { PROSE } from "#/components/ui/prose";

const WIDTHS = {
  /** A form, or one thing to decide: signing in, connecting an app. */
  narrow: "max-w-lg",
  /** Text to read: a source, the privacy policy. */
  text: "max-w-3xl",
  /** Cards, tables and charts. */
  wide: "max-w-5xl",
} as const;

/** A page under the fixed header: its PageHeading, then its PageSections. */
export function ContentPage({
  width = "wide",
  aside,
  children,
}: {
  width?: keyof typeof WIDTHS;
  /** The contents of the page or of its section, beside it on a wide screen: the docs'. */
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  const column = "flex min-w-0 flex-col gap-14";
  return (
    <main className="pt-[calc(var(--header-height)+clamp(2rem,7svh,4.5rem))] pb-24">
      {aside ? (
        // As wide as the site's header, so the contents start under its logo.
        <div className="gutter mx-auto grid max-w-7xl gap-12 lg:grid-cols-[15rem_minmax(0,1fr)] xl:gap-16">
          {aside}
          <div className={cn(column, WIDTHS[width])}>{children}</div>
        </div>
      ) : (
        <div className="gutter">
          <div className={cn(column, "mx-auto", WIDTHS[width])}>{children}</div>
        </div>
      )}
    </main>
  );
}

/**
 * A page's heading: the section of the site it's in (if it says), its title, and a paragraph or
 * two under it saying what the page is. Its buttons are at the right of the title, or of the
 * section where it says one, which leaves a long title the whole width.
 */
export function PageHeading({
  eyebrow,
  title,
  align = "start",
  action,
  children,
}: {
  /** Words, or a link back to the section's own page. */
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  /** `center` for a page that is one card or one box to type in. */
  align?: "start" | "center";
  /** The page's own buttons, such as "Manage keys". */
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  // Level with the section's name on a wide screen, and after all of it on a phone.
  const level = Boolean(eyebrow && action);
  return (
    <header
      className={cn(
        "flex flex-col gap-4",
        align === "center" && "items-center text-center",
        level && "md:grid md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-x-6",
      )}
    >
      {eyebrow && <div className="text-sm font-semibold text-nebula-soft">{eyebrow}</div>}
      <div
        className={cn(
          "flex min-w-0 flex-wrap items-end gap-4",
          align === "center" ? "justify-center" : "justify-between",
          level && "md:col-span-2 md:row-start-2",
        )}
      >
        <h1 className="heading min-w-0 text-4xl wrap-break-word">{title}</h1>
        {!level && action}
      </div>
      {children && (
        <div
          className={cn(
            "flex max-w-[64ch] flex-col gap-3 text-lg leading-relaxed text-foreground/85",
            level && "md:col-span-2 md:row-start-3",
          )}
        >
          {children}
        </div>
      )}
      {level && <div className="md:col-start-2 md:row-start-1">{action}</div>}
    </header>
  );
}

/** A section of a page, under its heading, which is a link to it where the section has an `id`. */
export function PageSection({
  id,
  title,
  className,
  children,
}: {
  id?: string;
  title: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={id && `${id}-heading`}
      className={cn("flex scroll-mt-[calc(var(--header-height)+1.5rem)] flex-col gap-5", className)}
    >
      <h2 id={id && `${id}-heading`} className="heading text-2xl">
        {id ? (
          <a href={`#${id}`} className="transition-colors hover:text-nebula-soft">
            {title}
          </a>
        ) : (
          title
        )}
      </h2>
      <div className={PROSE}>{children}</div>
    </section>
  );
}
