import { useEffect, useState, useSyncExternalStore } from "react";
import type { Insets } from "#/components/apps/viewport/insets";
import { perfLines, perfMode, perfReadings } from "./perf";

/**
 * What the portrait's drawing costs (perf.ts), over the foot of the space the panels leave,
 * only with `?perf` in the address. Nothing on the server's page: the address is read once
 * the page is live.
 */
export function PerfReadout({ insets }: { insets: Insets }) {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(perfMode() !== "off"), []);
  const reading = useSyncExternalStore(perfReadings.subscribe, perfReadings.get, () => null);
  if (!on || !reading) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-10 mx-auto w-fit rounded-md bg-black/75 px-2 py-1 font-mono text-[10px] leading-snug text-white/90 sm:text-[11px]"
      style={{ left: insets.left + 8, right: insets.right + 8, bottom: insets.bottom + 8 }}
    >
      {perfLines(reading).map((line) => (
        <div key={line}>{line}</div>
      ))}
    </div>
  );
}
