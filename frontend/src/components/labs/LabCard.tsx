// A lab as a card on the Classroom's page (/labs): its title above, then a picture of its
// instrument, the whole a link to the lab. Hovered or focused, a drawer slides up from the
// card's foot with what the lab is about. Where there's no hover (a phone, a tablet), the
// drawer sits under the picture instead, so the summary is never out of reach.
//
// A card with no link is a lab still being built: the same card, coming soon. It leads
// nowhere, its picture is dimmed until hovered, and its drawer has no "Open the lab".
import { useId } from "react";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import { PageAnchor, type PageLink } from "./LabStep";

/** A picture of the lab's instrument, as the lab's folder holds it: 1200 × 750 (16:10). */
export interface LabImage {
  src: string;
  alt: string;
}

/** How the drawer slides and the picture zooms: fast off the mark, settling gently. */
const EASE = "ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

/** Hovered or focused, the card opens: its drawer up, its picture zoomed. */
const OPENS = "group-hover:scale-[1.045] group-focus-visible:scale-[1.045]";

export function LabCard({
  title,
  image,
  summary,
  facts,
  badge,
  link,
  level = "h3",
}: {
  title: string;
  image: LabImage;
  summary: string;
  /** Short facts in the drawer: "15–20 min each", the textbook. */
  facts: string[];
  /** A word on the picture's corner, always shown: "3 activities", "Coming soon". */
  badge?: string;
  /** The lab's page. Without one, the lab is coming soon. */
  link?: PageLink;
  /** The title's heading level, one below the section the cards sit in. */
  level?: "h2" | "h3";
}) {
  const Heading = level;
  const titleId = useId();
  const summaryId = useId();
  const soon = !link;

  const body = (
    <>
      <Heading
        id={titleId}
        className={cn(
          "font-display text-[1.05rem] leading-tight font-extrabold tracking-wide uppercase transition-colors font-stretch-125%",
          soon
            ? "text-foreground/70 group-hover:text-foreground"
            : "text-foreground group-hover:text-nebula-soft",
        )}
      >
        {title}
      </Heading>

      <div
        className={cn(
          "relative isolate overflow-hidden rounded-2xl border border-border bg-card shadow-[0_18px_50px_-28px_rgb(0_0_0/0.9)] transition-[border-color,box-shadow] duration-500",
          soon
            ? "group-hover:border-white/20 group-focus-visible:border-white/30"
            : "group-hover:border-nebula/55 group-hover:shadow-[0_24px_70px_-26px_color-mix(in_oklab,var(--color-nebula)_70%,transparent)] group-focus-visible:border-nebula-soft",
          "group-focus-visible:ring-2 group-focus-visible:ring-nebula/60",
        )}
      >
        <div className="relative aspect-[16/10] overflow-hidden">
          <img
            src={image.src}
            alt={image.alt}
            width={1200}
            height={750}
            decoding="async"
            className={cn(
              "size-full object-cover duration-700",
              OPENS,
              EASE,
              soon
                ? "brightness-[0.62] grayscale-[45%] transition-[scale,filter] group-hover:brightness-90 group-hover:grayscale-0 group-focus-visible:brightness-90 group-focus-visible:grayscale-0"
                : "transition-[scale]",
            )}
          />
          {/* A sheen across the picture, so it reads as a card rather than a screenshot. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(160deg,rgb(255_255_255/0.06),transparent_38%,transparent_62%,rgb(5_6_12/0.55))]"
          />
          {badge && (
            <span
              className={cn(
                "absolute top-3 left-3 rounded-full border px-2.5 py-1 text-[11px] font-medium tracking-wide backdrop-blur-md",
                soon
                  ? "border-nebula/45 bg-[color-mix(in_oklab,var(--color-nebula)_30%,transparent)] text-nebula-soft"
                  : "border-white/15 bg-void/70 text-foreground/90",
              )}
            >
              {badge}
            </span>
          )}
        </div>

        {/* The drawer. Over the picture's foot, below it until hovered; under the picture
            where there's no hover. */}
        <div
          className={cn(
            "z-10 flex flex-col gap-2.5 border-t border-nebula/30 bg-[color-mix(in_oklab,var(--color-void)_80%,transparent)] px-5 pt-3.5 pb-4 backdrop-blur-xl transition-transform duration-500",
            "[@media(hover:hover)]:absolute [@media(hover:hover)]:inset-x-0 [@media(hover:hover)]:bottom-0 [@media(hover:hover)]:translate-y-full [@media(hover:hover)]:group-hover:translate-y-0 [@media(hover:hover)]:group-focus-visible:translate-y-0",
            EASE,
          )}
        >
          <p id={summaryId} className="text-sm leading-relaxed text-foreground/85">
            {summary}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
            <ul className="flex flex-wrap gap-1.5">
              {facts.map((fact) => (
                <li
                  key={fact}
                  className="rounded-full border border-border bg-secondary/50 px-2.5 py-0.5 text-xs text-muted-foreground"
                >
                  {fact}
                </li>
              ))}
            </ul>
            {!soon && (
              <span className="ml-auto flex items-center gap-1.5 text-sm font-medium text-nebula-soft">
                Open the lab
                <ArrowRightIcon className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" />
              </span>
            )}
          </div>
        </div>
      </div>
    </>
  );

  return link ? (
    <PageAnchor
      link={link}
      aria-labelledby={titleId}
      aria-describedby={summaryId}
      className="group flex flex-col gap-3 rounded-2xl outline-none"
    >
      {body}
    </PageAnchor>
  ) : (
    // Not a link, but focusable, so a keyboard can open its drawer as a hover does.
    <article
      tabIndex={0}
      aria-labelledby={titleId}
      aria-describedby={summaryId}
      className="group flex flex-col gap-3 rounded-2xl outline-none"
    >
      {body}
    </article>
  );
}
