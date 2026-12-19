import { Slot } from "radix-ui";
import { cn } from "cn";
import { BUTTON, SIZE, WEIGHT } from "./looks";

/** A button of one icon: each as tall as the button of words of its name, so they share a row. */
const ICON_SIZE = {
  /** In a row or a card's corner: copy, dismiss. */
  "icon-sm": "size-9 p-0",
  icon: "size-10 p-0 text-sm [&_svg]:size-5",
  /** Among a page's own buttons. */
  "icon-lg": "size-11 p-0 text-sm [&_svg]:size-5",
} as const;

export interface ButtonLook {
  /** How much it asks to be pressed: one `main` to a card or a page, the rest `plain`. */
  variant?: keyof typeof WEIGHT;
  /** `lg` for a page's own buttons and a form's, `md` in a card, `sm` in its corner. */
  size?: keyof typeof SIZE | keyof typeof ICON_SIZE;
}

/** A button's classes, for an element <Button> can't be: prefer <Button asChild>. */
export function buttonLook(
  { variant = "plain", size = "md" }: ButtonLook = {},
  className?: string,
) {
  return cn(BUTTON, WEIGHT[variant], { ...SIZE, ...ICON_SIZE }[size], className);
}

/** A button of words, or of one icon (`size="icon"`). A link as its child, `asChild`. */
export function Button({
  className,
  variant = "plain",
  size = "md",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> & ButtonLook & { asChild?: boolean }) {
  const Element = asChild ? Slot.Root : "button";
  return (
    <Element
      data-slot="button"
      className={cn("shrink-0 whitespace-nowrap", buttonLook({ variant, size }, className))}
      {...props}
    />
  );
}
