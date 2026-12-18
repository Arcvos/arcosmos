import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { cn } from "cn";
import { ROUND_BUTTON } from "#/components/apps/viewport/surface";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";

/** Copies text to the clipboard. `copied` stays true for a moment after each copy. */
export function useCopy() {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Clipboard access can be refused (an insecure origin, a denied permission). The
      // text is on the page to select by hand, so there is nothing more to do.
    }
  }

  return { copied, copy };
}

/** An icon button that copies `text`, confirming with a check for a moment. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const { copied, copy } = useCopy();

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => copy(text)}
          aria-label={label}
          className={cn(
            ROUND_BUTTON,
            "size-7 text-muted-foreground hover:text-foreground [&_svg]:size-3.5",
          )}
        >
          {copied ? <CheckIcon className="text-nebula-soft" /> : <CopyIcon />}
        </button>
      </TooltipTrigger>
      <TooltipContent>{copied ? "Copied" : label}</TooltipContent>
    </Tooltip>
  );
}
