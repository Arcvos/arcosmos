// What a lab's page tells the frame through its route: the lab's name and the way out,
// which the layout (routes/_lab.tsx) draws in the top left corner. A page returns it from
// its route's beforeLoad as `labShell`, so it's there on the server's render too:
//
//   beforeLoad: () => ({ labShell: { title: "Scale of the universe", exit: { ... } } }),
export interface LabShellInfo {
  /** The lab's name, beside the way out on a wide screen. */
  title: string;
  /** A word after the name: "Prototype". */
  tag?: string;
  /**
   * Where leaving goes, a page with no search (route context reaches the browser as JSON),
   * and what that page is called ("Labs").
   */
  exit: { link: { to: string; params?: Record<string, string> }; label: string };
}

/** The deepest match's `labShell`, if any route on the way gave one. */
export function labShellOf(matches: readonly { context: unknown }[]): LabShellInfo | null {
  for (let i = matches.length - 1; i >= 0; i--) {
    const context = matches[i].context as { labShell?: LabShellInfo } | undefined;
    if (context?.labShell) return context.labShell;
  }
  return null;
}
