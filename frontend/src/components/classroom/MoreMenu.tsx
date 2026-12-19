// A "…" button whose menu opens small forms on the page: a class's, and an assignment's.
import { useRef } from "react";
import { EllipsisIcon } from "lucide-react";
import { Button } from "#/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";

export interface MenuChoice {
  icon: React.ReactNode;
  label: string;
  onChoose: () => void;
}

export function MoreMenu({
  trigger,
  choices,
}: {
  /** The button's looks and its name for a screen reader. */
  trigger: React.ComponentProps<typeof Button>;
  choices: MenuChoice[];
}) {
  // What's chosen opens once the menu has closed, so it can take the focus: an open menu keeps
  // it, and a closing one gives it back to the button.
  const chosen = useRef<(() => void) | null>(null);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button {...trigger}>
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          const open = chosen.current;
          if (!open) return;
          event.preventDefault();
          chosen.current = null;
          open();
        }}
      >
        {choices.map(({ icon, label, onChoose }) => (
          <DropdownMenuItem
            key={label}
            onSelect={() => {
              chosen.current = onChoose;
            }}
          >
            {icon}
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
