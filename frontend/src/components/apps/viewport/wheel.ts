// The scroll wheel inside a Viewport. A visual that zooms takes every wheel over it, Ctrl or
// not, so a scroll zooms at once and never moves the page; it also takes the focus, so its
// keys work from then on. The inspector scrolls itself and nothing else.

/** Pixels per line, for a wheel that reports lines (Firefox with some mice). */
const LINE = 16;

/** A wheel's vertical movement in pixels, whatever unit it reported. */
export function wheelPixels(event: WheelEvent, page = 800) {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return event.deltaY * LINE;
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) return event.deltaY * page;
  return event.deltaY;
}

/** A field the person may be typing in, which a scroll elsewhere shouldn't take focus from. */
function typing(el: Element | null) {
  return (
    el instanceof HTMLElement &&
    (el.isContentEditable || el.matches("input:not([type=range]):not([type=button]), textarea"))
  );
}

/** Focuses the visual a wheel is over, unless the focus is there already or in a text field. */
export function focusVisual(el: HTMLElement) {
  const active = document.activeElement;
  if (active === el || typing(active)) return;
  el.focus({ preventScroll: true });
}

/** Whether `el` can scroll further the way a wheel moves, on the axis it mostly moves along. */
function scrollsFurther(el: Element, event: WheelEvent) {
  const style = getComputedStyle(el);
  const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY);
  if (sideways) {
    if (!/(auto|scroll)/.test(style.overflowX)) return false;
    const end = el.scrollWidth - el.clientWidth;
    return event.deltaX < 0 ? el.scrollLeft > 0 : el.scrollLeft < end - 1;
  }
  if (!/(auto|scroll)/.test(style.overflowY)) return false;
  const end = el.scrollHeight - el.clientHeight;
  return event.deltaY < 0 ? el.scrollTop > 0 : el.scrollTop < end - 1;
}

/**
 * Keeps a wheel inside `root`: it scrolls whatever under the pointer can still scroll that
 * way, between the pointer and `root`, and otherwise nothing, never the page. Ctrl + scroll
 * is left to the browser, which zooms the page with it. Returns the cleanup.
 */
export function containWheel(root: HTMLElement) {
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey) return;
    for (let el = event.target as Element | null; el; el = el.parentElement) {
      if (scrollsFurther(el, event)) return;
      if (el === root) break;
    }
    event.preventDefault();
  };
  root.addEventListener("wheel", onWheel, { passive: false });
  return () => root.removeEventListener("wheel", onWheel);
}
