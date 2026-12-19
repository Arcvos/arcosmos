// A lab's drawing beside one card, across the whole window: where a student starts from a
// professor's link (/a/<code>), and where a professor makes one (/classroom/assign/...). On a
// phone the card is under the drawing.
import { cn } from "cn";
import type { LabImage } from "#/components/labs/LabCard";
import { PANEL } from "#/components/ui/looks";

export function Cover({
  image,
  side,
  children,
}: {
  image: LabImage;
  /** Which side the card is on. */
  side: "left" | "right";
  children: React.ReactNode;
}) {
  return (
    <main className="gutter flex min-h-dvh flex-col items-center justify-center gap-6 bg-black py-6 lg:flex-row lg:gap-10 lg:py-10">
      <div className={cn("w-full min-w-0 lg:flex-1", side === "left" && "lg:order-2")}>
        {/* Its edges fade into the page: the drawing's sky isn't quite black. */}
        <img
          src={image.src}
          alt={image.alt}
          width={1200}
          height={750}
          className="mx-auto max-h-[34svh] w-auto max-w-full object-contain mask-intersect mask-x-from-96% mask-x-to-100% mask-y-from-95% mask-y-to-100% lg:max-h-[84svh] lg:w-full"
        />
      </div>
      <div
        className={cn(
          PANEL,
          "flex w-full max-w-lg shrink-0 flex-col gap-5 p-5 sm:p-6.5 lg:w-107 lg:max-w-none",
        )}
      >
        {children}
      </div>
    </main>
  );
}

/** The card's title, what it's for over it, and a line of facts under it. */
export function CoverHeading({
  over,
  title,
  facts,
}: {
  over?: React.ReactNode;
  title: string;
  facts?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-2">
      {over && <div className="text-sm text-muted-foreground">{over}</div>}
      <h1 className="heading text-2xl">{title}</h1>
      {facts && <p className="text-sm text-muted-foreground">{facts}</p>}
    </header>
  );
}
