import { CheckIcon, LinkIcon } from "lucide-react";
import { cn } from "cn";
import { useCopy } from "#/components/apps/CopyButton";
import { Button } from "#/components/ui/button";
import { ICON_BUTTON } from "#/components/ui/looks";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { studentLink } from "#/lib/assignment-codes";

/** Copies an assignment's student link: an icon alone in a list, or a button of words. */
export function CopyLink({ code, words = false }: { code: string; words?: boolean }) {
  const { copied, copy } = useCopy();
  const onClick = () => void copy(studentLink(window.location.origin, code));
  if (words) {
    return (
      <Button size="lg" onClick={onClick}>
        {copied ? <CheckIcon /> : <LinkIcon />}
        {copied ? "Copied" : "Copy student link"}
      </Button>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label="Copy student link"
          onClick={onClick}
          className={cn(ICON_BUTTON, "size-9 [&_svg]:size-4")}
        >
          {copied ? <CheckIcon className="text-nebula-soft" /> : <LinkIcon />}
        </button>
      </TooltipTrigger>
      <TooltipContent>{copied ? "Copied" : "Copy student link"}</TooltipContent>
    </Tooltip>
  );
}
