// The stars' chart in words (components/labs/shell/LabWords.tsx): each star with the numbers the
// chart places it by, so a question is answered from them as it is from the chart.
import { WordsTable } from "#/components/labs/InWords";
import { signed } from "./text";
import type { MagStar } from "./model";
import type { Show, Situation } from "./lab";

export function StarsInWords({
  stars,
  show,
  s,
}: {
  stars: readonly MagStar[];
  show: Show;
  s: Situation;
}) {
  const height = (star: MagStar) => (show === "ten" ? star.absG : star.g)?.value ?? null;
  // In the order the chart has them, left to right.
  const rows = [...stars].sort((a, b) =>
    show === "sky" ? (a.g?.value ?? Infinity) - (b.g?.value ?? Infinity) : a.ly.value - b.ly.value,
  );
  const lists = (star: MagStar) =>
    [star.brightRank !== null && "brightest", star.nearRank !== null && "nearest"]
      .filter(Boolean)
      .join(", ");
  const g = (value: number | null) => (value === null ? "No G" : signed(Number(value.toFixed(1))));
  return (
    <>
      <p>
        A star's height is its magnitude,{" "}
        {show === "ten" ? "as it would look from 10 parsecs" : "as it looks from Earth"}: the
        smaller the number, the higher and the brighter.{" "}
        {show === "sky"
          ? "The stars are in order, the brightest at the left."
          : "Distance runs across, the nearest at the left, each step ten times the last."}
      </p>
      <p>
        {show === "ten"
          ? `A dashed line marks the Sun from 10 parsecs, at ${g(s.sun)}. Another marks 10 parsecs, ${s.standardLy.toFixed(1)} light-years.`
          : `A dashed line marks the faintest an eye can see from a dark place, at ${g(s.eye)}.`}
      </p>
      <WordsTable
        caption={show === "sky" ? "The stars, brightest first" : "The stars, nearest first"}
        heads={["Star", "Magnitude", ...(show === "sky" ? [] : ["Light-years"]), "In the list of"]}
        rows={rows.map((star) => [
          star.name,
          g(height(star)),
          ...(show === "sky" ? [] : [Number(star.ly.value.toPrecision(3)).toLocaleString("en-US")]),
          lists(star),
        ])}
      />
    </>
  );
}
