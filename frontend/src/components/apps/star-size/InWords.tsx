// The star size drawings in words (components/labs/shell/LabWords.tsx). The row of stars has its
// numbers written under it already; the light curve and the measured widths are drawings alone.
import { WordsTable } from "#/components/labs/InWords";
import type { Situation, StarSizeState } from "./lab";
import { FADE_STARTS_MS, lightAt } from "./moon";
import { ROWS, type StarName } from "./rows";
import { TAIL_MS } from "./Occultation";

/** How often the light curve is read out, in milliseconds. */
const READ_MS = 5;

/** The light curve as read off the drawing: the share of the light left at each time. */
export function lightRows(fade: number): string[][] {
  const end = Math.ceil((FADE_STARTS_MS + fade + TAIL_MS) / 10) * 10;
  return Array.from({ length: end / READ_MS + 1 }, (_, i) => {
    const ms = i * READ_MS;
    return [`${ms} ms`, `${Math.round(100 * lightAt((ms - FADE_STARTS_MS) / fade))}%`];
  });
}

export function StarsInWords({
  s,
  row,
  show,
  same,
}: {
  s: Situation;
  row: StarSizeState["row"];
  show: StarSizeState["show"];
  same: number;
}) {
  if (show === "moon") {
    return (
      <>
        <p>
          The Moon's dark edge passes over the star's disk from one side to the other. The light
          holds steady, falls as the edge covers the disk, the fastest at the middle, and is then
          gone.
        </p>
        <WordsTable
          caption="How much of the star's light is left"
          heads={["Time", "Light"]}
          rows={lightRows(s.moon.fade)}
        />
      </>
    );
  }
  if (show === "methods") {
    const rows = (["moon", "telescopes"] as const).flatMap((method) =>
      s.moon.widths[method].map((m) => [
        `${m.year}, ${method === "moon" ? "the Moon's edge" : "telescopes combined"}`,
        `${m.mas} ± ${m.error}`,
      ]),
    );
    return (
      <>
        <p>Each measured width is a dot, with a line as long as its error to each side.</p>
        <WordsTable
          caption="Widths as measured, in milliarcseconds"
          heads={["Year and method", "Width"]}
          rows={rows}
        />
      </>
    );
  }
  const names = ROWS[row].stars as readonly StarName[];
  return (
    <>
      <p>
        {show === "same" || show === "sizes"
          ? `The stars stand in a row, each drawn as wide as it would look from ${same} light-years away. From one distance, a star twice as wide looks twice as wide.`
          : names.length === 1
            ? "The star is drawn as wide as it looks from Earth."
            : "The stars stand in a row, each drawn as wide as it looks from Earth, on one scale."}
        {show === "range" &&
          " Two dashed circles show the narrowest and the widest its error allows."}{" "}
        What is given of each is written under it.
      </p>
      {(show === "same" || show === "sizes") && (
        <WordsTable
          caption={`How wide each looks from ${same} light-years`}
          heads={["Star", "Milliarcseconds"]}
          rows={names.map((name) => {
            const star = s.stars[name];
            return [star.name, ((star.mas.value * star.ly.value) / same).toFixed(1)];
          })}
        />
      )}
    </>
  );
}
