// The habitable zone chart in words, in a lab's step card (components/labs/InWords.tsx).
import { WordsTable } from "#/components/labs/InWords";
import { CROWDING_NOTE } from "#/components/apps/viewport/density";
import type { Plotted } from "./chart";
import type { SolarPlanet } from "./solar";
import { bandRows, kelvins, planetRows, starlightText } from "./words";

export function ChartInWords({
  plotted,
  mask,
  solar,
}: {
  plotted: Plotted | null;
  mask: Uint8Array | null;
  solar: readonly SolarPlanet[];
}) {
  if (!plotted || !mask) return <p>The planets are still loading.</p>;
  return (
    <>
      <p>
        Starlight runs across, in times Earth's, the most at the left, each step ten times the last.
        The star's temperature runs up, the hottest at the top.
      </p>
      {solar.length > 0 && (
        <p>
          The Sun's planets are marked in a row at {kelvins(solar[0].temperature)} K:{" "}
          {solar.map((s) => `${s.label} at ${starlightText(s.x)}`).join(", ")}.
        </p>
      )}
      <WordsTable
        caption="The habitable zone's bands, in times Earth's starlight"
        heads={["Star", "Inner band", "Wider band"]}
        rows={bandRows().map((r) => [r.temperature, r.inner, r.wider])}
      />
      <p>Between these temperatures the edges run smoothly. The bands end at the first and last.</p>
      <WordsTable
        caption="Where the planets are"
        heads={["Star", "Planets, by times Earth's starlight"]}
        rows={planetRows(plotted, mask).map((r) => [r.temperature, r.where])}
      />
      <p>{CROWDING_NOTE}</p>
      <p>
        To read a place yourself, or to pick a planet, put the focus on the chart and press Enter: a
        cursor says where it is, whether that is in a band, and which planet is nearest.
      </p>
    </>
  );
}
