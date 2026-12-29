// The details drawer: more than a card or a note has room for, opened from one (a body's
// details, where its radius comes from). It slides in from a side on a wider screen and up
// from the bottom on a phone, over the drawing but not blocking it: the rest of the lab still
// works while it's open, and nothing behind it dims. Escape or ✕ closes it.
import { useEffect, useRef } from "react";
import { XIcon } from "lucide-react";
import { cn } from "cn";
import { LAB_SURFACE } from "./surface";

/** The side it slides in from, on a wider screen, and how it sits there. */
const SIDES = {
  right: { at: "md:right-0 md:rounded-l-xl md:border-r-0", shut: "md:translate-x-full" },
  left: { at: "md:left-0 md:rounded-r-xl md:border-l-0", shut: "md:-translate-x-full" },
};

/**
 * The drawer. `open` slides it in; keep `children` while it slides out, so it doesn't empty
 * on its way. Focus moves to it as it opens, and back to what opened it as it closes. Open it
 * from the `left` where the step's card is at the right, or it would cover the question.
 */
export function LabDrawer({
  open,
  title,
  side = "right",
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  side?: keyof typeof SIDES;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement as HTMLElement | null;
    close.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      opener.current?.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  return (
    <aside
      aria-label={title}
      inert={!open}
      className={cn(
        LAB_SURFACE,
        "absolute inset-x-0 bottom-0 z-30 flex max-h-[85%] flex-col rounded-t-xl border-b-0 shadow-2xl shadow-black/50 transition-transform duration-300 ease-out motion-reduce:transition-none md:inset-x-auto md:inset-y-0 md:max-h-none md:w-96 md:rounded-none md:border-y-0",
        SIDES[side].at,
        open
          ? "translate-y-0 md:translate-x-0"
          : cn("translate-y-full md:translate-y-0", SIDES[side].shut),
      )}
    >
      <header className="flex items-center gap-3 border-b py-3 pr-3 pl-5">
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h2>
        <button
          ref={close}
          type="button"
          onClick={onClose}
          aria-label="Close the details"
          title="Close (Esc)"
          className="flex size-10 items-center justify-center rounded-full text-foreground/85 outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <XIcon className="size-4.5" />
        </button>
      </header>
      <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4 scrollbar-thin">{children}</div>
    </aside>
  );
}
