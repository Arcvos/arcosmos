// What's picked on the diagram, as sections of its card: a star, the Sun among them, and a
// selected box of stars.
import { Link } from "@tanstack/react-router";
import type { CatalogInfo } from "api/rpc";
import { DownloadIcon, FileTextIcon, WaypointsIcon } from "lucide-react";
import { counted } from "#/components/apps/head-text";
import { NEAREST_STARS } from "#/components/apps/lookup/NearbyStars";
import { Hint } from "#/components/apps/parts";
import { brightStarInfo } from "#/components/apps/pick/brightStar";
import { nearbyStarInfo } from "#/components/apps/pick/nearbyStar";
import { bareStarInfo, minus, type StarInfo } from "#/components/apps/pick/starInfo";
import type { BesideSun } from "#/components/apps/pick/starObject";
import { StarPick } from "#/components/apps/pick/StarPick";
import { PickSection, Tile } from "#/components/apps/viewport/card";
import { Facts, GroupLabel } from "#/components/ui/facts";
import { PLAIN_BUTTON } from "#/components/ui/looks";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import type { Luminary } from "./bright";
import { saveFile, selectionCsv } from "./export";
import type { Box, Census, Plotted } from "./plot";
import { SUN } from "./scales";
import { SkyInset } from "./SkyInset";
import type { RecordState } from "./useStars";

/** Where the Sun's values come from, wherever they're shown. */
const SUN_SOURCE =
  "Casagrande & VandenBerg (2018, MNRAS 479, L102). The Sun is in no catalog with a Gaia magnitude, so the diagram marks it by these.";

/** What's picked, as the card shows it. */
export type Picked =
  | { kind: "sun" }
  /** One of the brightest stars, marked from Hipparcos. */
  | { kind: "bright"; luminary: Luminary }
  | {
      kind: "star";
      /** Its row's key in the stream. */
      key: string;
      /** Its name or designation, from the stream: shown while its record loads. */
      label: string;
      record: RecordState | null;
    };

const SUN_INFO: StarInfo = bareStarInfo({
  key: "sun",
  title: "Sun",
  keyValues: [
    { label: "Absolute G", value: String(SUN.absoluteG), source: SUN_SOURCE },
    { label: "BP − RP", value: String(SUN.bpRp), source: SUN_SOURCE },
  ],
  notes: [
    {
      tone: "info",
      title: "Reference values, not a catalog's",
      text: `${SUN_SOURCE} Every luminosity on the right-hand axis is given against it.`,
    },
  ],
});

/** What's picked's object, once it's known: the Sun's card leads to its page alone. */
export function pickedObjectId(picked: Picked | null): string | null {
  if (picked?.kind === "bright") return picked.luminary.star.object?.id ?? null;
  if (picked?.kind !== "star" || picked.record?.status !== "done") return null;
  return picked.record.star.object?.id ?? null;
}

function pickedInfo(
  picked: Picked,
  catalogs: { nearby: CatalogInfo[]; bright: CatalogInfo[] },
): StarInfo {
  if (picked.kind === "sun") return SUN_INFO;
  if (picked.kind === "bright") {
    const { star, label } = picked.luminary;
    return brightStarInfo({ key: `hip:${star.hip}`, label, star }, catalogs.bright, "diagram");
  }
  const { key, label, record } = picked;
  if (record?.status === "done") {
    return nearbyStarInfo(key, record.star, catalogs.nearby, "diagram");
  }
  return bareStarInfo({
    key,
    title: label,
    status:
      record?.status === "error"
        ? { text: record.message, tone: "error" }
        : { text: "Loading its record", tone: "busy" },
  });
}

/** The picked star: its two values that place it first, then every other one. */
export function PickedStar({
  picked,
  besideSun,
  catalogs,
  onClear,
}: {
  picked: Picked;
  /** Whether it has a size to show beside the Sun's. */
  besideSun: BesideSun;
  /** The catalogs the stream's rows and the brightest stars came from. */
  catalogs: { nearby: CatalogInfo[]; bright: CatalogInfo[] };
  onClear: () => void;
}) {
  const star = pickedInfo(picked, catalogs);
  return (
    <StarPick
      star={star}
      besideSun={besideSun}
      actions={
        picked.kind === "sun" ? (
          <Tile asChild>
            <Link to="/stars/$slug" params={{ slug: "sun" }}>
              <FileTextIcon />
              Full page
            </Link>
          </Tile>
        ) : (
          // A row of the nearby-stars table, so its page lists the stars around it.
          picked.kind === "star" &&
          star.objectId && (
            <Tile asChild>
              <Link
                {...objectLink(idPath({ id: star.objectId }))}
                hash={NEAREST_STARS}
                title="The stars nearest it, on its page"
              >
                <WaypointsIcon />
                Nearest stars
              </Link>
            </Tile>
          )
        )
      }
      onClear={onClear}
    />
  );
}

/** A range of a quantity, as the selection prints it. */
function range(from: number, to: number) {
  return `${minus(String(Number(from.toFixed(2))))} to ${minus(String(Number(to.toFixed(2))))}`;
}

/** The selected box: how many stars it holds, and where they are in space. */
export function Selection({
  plotted,
  mask,
  selection,
  census,
  reach,
  onClear,
}: {
  plotted: Plotted;
  mask: Uint8Array;
  selection: Box;
  census: Census;
  /** How far the shown stars reach, parsecs. */
  reach: number;
  onClear: () => void;
}) {
  const share = census.shown > 0 ? (100 * census.selected) / census.shown : 0;
  return (
    <PickSection
      label="Selection"
      // The same selection, while a filter changes how many stars it holds.
      pickKey={`box:${selection.x0},${selection.x1},${selection.y0},${selection.y1}`}
      clearLabel="Clear the selection"
      onClear={onClear}
      title={counted(census.selected, "star")}
      kind={`${share >= 0.1 ? share.toFixed(1) : share.toPrecision(1)}% of those plotted`}
    >
      <Facts
        columns={2}
        facts={[
          { label: "BP − RP", value: range(selection.x0, selection.x1) },
          { label: "Absolute G", value: range(selection.y0, selection.y1) },
        ]}
      />
      <div className="flex flex-col gap-2">
        <GroupLabel>
          Where they are around the Sun
          <Hint label="About the map of the selection">
            Each selected star at its place in space, out to {Math.round(reach)} pc, with the Sun at
            the middle and the galactic plane as the ellipse. Drag to turn it. Stars of one kind are
            scattered among all the others, not gathered in one place.
          </Hint>
        </GroupLabel>
        <div className="mx-auto w-full max-w-52 md:max-w-60">
          <SkyInset plotted={plotted} mask={mask} selection={selection} reach={reach} />
        </div>
      </div>
      <button
        type="button"
        className={PLAIN_BUTTON}
        disabled={census.selected === 0}
        title="The selected stars as a CSV file: catalog, record, name, color, absolute G, distance, parallax over error and planet count, as the diagram holds them"
        onClick={() =>
          saveFile(
            selectionCsv(plotted, mask, selection),
            "hr-selection.csv",
            "text/csv;charset=utf-8",
          )
        }
      >
        <DownloadIcon />
        Download as CSV
      </button>
    </PickSection>
  );
}
