// "The drawing in words" for a lab whose question is a headline over the drawing (LabHeadline):
// a link at the drawing's foot that opens the words in the details drawer. In the side card the
// same words fold under the question instead (components/labs/InWords.tsx).
import { useCallback, useState } from "react";
import { cn } from "cn";
import { LINK_BUTTON } from "#/components/ui/looks";
import { LabDrawer } from "./LabDrawer";

/** The link, to put at the foot, and the drawer, to put in the frame. */
export function useLabWords() {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return {
    link: (
      <button type="button" onClick={() => setOpen(true)} className={cn(LINK_BUTTON, "min-h-6")}>
        The drawing in words
      </button>
    ),
    /** What it says is worked out only while it's open. */
    drawer: (words: () => React.ReactNode) => (
      <LabDrawer open={open} title="The drawing in words" onClose={close}>
        {open && (
          <div className="flex flex-col gap-3 text-sm leading-relaxed text-foreground/85">
            {words()}
          </div>
        )}
      </LabDrawer>
    ),
  };
}
