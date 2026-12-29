import { useEffect } from "react";

/**
 * The step last shown in this tab, kept past a component: moving from a chart to a system's
 * orbits builds the page's pieces anew.
 */
let shown: string | null = null;

/**
 * Moves the focus to a step's words as the step opens, so a keyboard goes on from there and a
 * screen reader reads its number and title. Without it the focus stays on Next, or is lost
 * where the button pressed has gone. Not for the first step a page opens on: that is a page
 * load like any other.
 */
export function useStepFocus(el: HTMLElement | null, activity: string, index: number) {
  useEffect(() => {
    if (!el) return;
    const step = `${activity}:${index}`;
    const before = shown;
    shown = step;
    if (before === null || before === step) return;
    // Another activity's step is where the reader left it: this one's page has just opened.
    if (!before.startsWith(`${activity}:`)) return;
    el.scrollTop = 0;
    el.focus({ preventScroll: true });
  }, [el, activity, index]);
}
