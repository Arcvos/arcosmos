import { createContext, useContext } from "react";

/**
 * Where menus, tooltips and sheets portal to: the body, unless an element filling the
 * screen provides itself. While an element is full screen (the Fullscreen API, or the top
 * layer), nothing outside it shows, so a portal to the body would open unseen.
 */
export const PortalContainer = createContext<HTMLElement | null>(null);

/** The container for a Radix portal: undefined means the body. */
export function usePortalContainer() {
  return useContext(PortalContainer) ?? undefined;
}
