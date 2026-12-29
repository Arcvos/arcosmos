// The H-R diagram in words, in a lab's step card (components/labs/InWords.tsx).
import { WordsTable } from "#/components/labs/InWords";
import { CROWDING_NOTE } from "#/components/apps/viewport/density";
import type { Luminary } from "./bright";
import type { Plotted } from "./plot";
import { bpRpForTemperature, REGION_LABELS, SUN, TEMPERATURE_TICKS } from "./scales";
import { RADIUS_COLORS, radiusRows, starRows } from "./words";

export function DiagramInWords({
  plotted,
  mask,
  regions,
  radii,
  bright,
}: {
  plotted: Plotted | null;
  mask: Uint8Array | null;
  /** Whether the diagram names its groups, and draws the lines of constant radius. */
  regions: boolean;
  radii: boolean;
  /** The brightest stars marked on it, or null while they're hidden. */
  bright: Luminary[] | null;
}) {
  if (!plotted || !mask) return <p>The stars are still loading.</p>;
  const marks = (bright ?? []).filter((s) => s.plotted < 0);
  return (
    <>
      <p>
        Color runs across, as BP − RP: blue at the left, red at the right. Absolute G runs down:
        small numbers, the luminous stars, are at the top. The Sun is marked at BP − RP {SUN.bpRp},
        absolute G {SUN.absoluteG}.
      </p>
      <p>
        The scale along the top gives a main-sequence star's temperature:{" "}
        {TEMPERATURE_TICKS.map(
          (t) =>
            `${t.toLocaleString("en-US")} K at ${bpRpForTemperature(t)
              .toFixed(1)
              .replace(/^-0\.0$/, "0.0")
              .replace("-", "−")}`,
        ).join(", ")}
        .
      </p>
      <WordsTable
        caption="Where the stars are"
        heads={["BP − RP", "Stars, by absolute G"]}
        rows={starRows(plotted, mask).map((r) => [r.color, r.where])}
      />
      <p>{CROWDING_NOTE}</p>
      {regions && (
        <p>
          Names written on it:{" "}
          {REGION_LABELS.map(
            (r) => `${r.label}, near BP − RP ${r.bpRp} and absolute G ${r.absoluteG}`,
          )
            .join("; ")
            .replaceAll(" -", " −")}
          .
        </p>
      )}
      {radii && (
        <WordsTable
          caption="Lines of constant radius: the absolute G each is at"
          heads={["Radius", ...RADIUS_COLORS.map((c) => `At BP − RP ${c}`)]}
          rows={radiusRows()}
        />
      )}
      {marks.length > 0 && (
        <p>
          The ✦ marks highest on it, by absolute G:{" "}
          {[...marks]
            .sort((a, b) => a.absoluteG - b.absoluteG)
            .slice(0, 12)
            .map((s) => `${s.label} ${s.absoluteG.toFixed(1).replace("-", "−")}`)
            .join(", ")}
          . The other marks lie below these.
        </p>
      )}
      <p>
        To read a place yourself, or to pick a star, put the focus on the diagram and press Enter: a
        cursor says where it is and which star is nearest.
      </p>
    </>
  );
}
