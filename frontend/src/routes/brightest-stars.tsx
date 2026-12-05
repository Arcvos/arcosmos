import { Link, createFileRoute } from "@tanstack/react-router";
import { formatPublished, formatValue, lightYearsText, oneSigma } from "#/components/apps/format";
import { ObjectLink } from "#/components/apps/parts";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import {
  ListNotes,
  ListRequest,
  ListSources,
  ListTable,
  ListUnreachable,
} from "#/components/lists/ListParts";
import { BRIGHTEST_REQUEST, LIST_LENGTH, listGraph } from "#/components/lists/lists";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { listInProse } from "#/components/apps/head-text";
import { SHARE_IMAGES } from "#/lib/share-images";
import { pageHead, siteUrl } from "#/lib/site";
import { brightestStars } from "#/server/lists";

const TITLE = "The Brightest Stars";

/** A parallax this many times its error or better gives a distance, as the apps require. */
const PARALLAX_OVER_ERROR_MIN = 5;

type Data = Awaited<ReturnType<typeof brightestStars>>;
type Row = Data["rows"][number];

// The stars that look brightest from Earth, as Hipparcos measured them (GET /stars/bright).
export const Route = createFileRoute("/brightest-stars")({
  loader: () => brightestStars(),
  head: ({ loaderData }) => {
    const names = listInProse(loaderData?.rows.slice(0, 3).map(nameOf) ?? []);
    return pageHead({
      title: `The brightest stars in the night sky: the top ${LIST_LENGTH}, by magnitude | Arcosmos`,
      description: `The ${LIST_LENGTH} brightest stars in the sky${names ? `, from ${names} down` : ""}: each one's magnitude, color and distance as the Hipparcos satellite measured them.`,
      canonical: siteUrl("/brightest-stars"),
      structuredData: listGraph("/brightest-stars"),
      image: SHARE_IMAGES.brightestStars,
    });
  },
  component: BrightestStarsPage,
  errorComponent: () => <ListUnreachable title={TITLE} />,
});

/** A row's name: its object's, else its Hipparcos number. */
function nameOf(row: Row) {
  return row.object?.canonical_name ?? `HIP ${row.hip}`;
}

/** Whether a star's parallax is good enough for a distance. */
function placed(row: Row) {
  const sigma = row.parallax && oneSigma(row.parallax);
  return !!row.parallax && !!sigma && Number(row.parallax.value) / sigma >= PARALLAX_OVER_ERROR_MIN;
}

function BrightestStarsPage() {
  const { origin, rows, total, catalogs } = Route.useLoaderData();
  const unplaced = rows.filter((r) => !placed(r)).length;

  return (
    <ContentPage>
      <PageHeading eyebrow="Star lists" title={TITLE}>
        <p>
          The {LIST_LENGTH} brightest stars in the sky, brightest first, as the Hipparcos satellite
          measured them: the {total.toLocaleString("en-US")} stars of its catalog, ranked by its own
          magnitude, Hp. The lower the magnitude, the brighter the star: each step of 5 is a factor
          of 100.
        </p>
        <p>
          Bright isn't near. Sirius is bright because it is close, Rigel and Deneb because each
          gives out tens of thousands of times the Sun's light, or more. The{" "}
          <Link to="/apps/hr" className="text-nebula-soft hover:underline">
            H–R diagram
          </Link>{" "}
          places them by how luminous they are.
        </p>
      </PageHeading>

      <PageSection title={`The ${LIST_LENGTH} brightest`}>
        <ListTable>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10 text-right">#</TableHead>
              <TableHead>Star</TableHead>
              <TableHead className="text-right">Hp (mag)</TableHead>
              <TableHead className="text-right">B − V (mag)</TableHead>
              <TableHead className="text-right">Distance (light-years)</TableHead>
              <TableHead className="text-right">Parallax (mas)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, i) => (
              <TableRow key={row.hip}>
                <TableCell className="text-right text-muted-foreground">{i + 1}</TableCell>
                <TableCell>
                  <div className="flex flex-col">
                    {row.object ? <ObjectLink object={row.object} /> : <span>{nameOf(row)}</span>}
                    <span className="text-xs text-muted-foreground">HIP {row.hip}</span>
                  </div>
                </TableCell>
                <TableCell className="text-right">{formatValue(row.hp.value)}</TableCell>
                <TableCell className="text-right">
                  {row.bv ? (
                    formatValue(row.bv.value)
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {placed(row) && row.distance ? (
                    lightYearsText(row.distance)
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-right text-muted-foreground">
                  {row.parallax ? formatPublished(row.parallax) : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </ListTable>
        {unplaced > 0 && (
          <p className="max-w-3xl text-xs leading-relaxed text-muted-foreground">
            A dash for a distance: the parallax is less than {PARALLAX_OVER_ERROR_MIN} times its
            error, too uncertain to give one ({unplaced} of these stars).
          </p>
        )}
      </PageSection>

      <ListNotes>
        <p>
          Hipparcos's Hp band is wider and redder than the V band most published lists use, so red
          stars such as Betelgeuse and Antares rank higher here than by V. Many of the brightest
          stars are variable, and a few are pairs Hipparcos measured as one.
        </p>
        <p>
          Magnitudes, colors and parallaxes are printed as the catalog publishes them, from the 2007
          new reduction of Hipparcos's data. A distance is 1 over the parallax, with the parallax's
          uncertainty carried through to first order, and rounded to it. Gaia can't measure most of
          these stars: they're too bright for its detectors.
        </p>
      </ListNotes>

      <ListRequest origin={origin} path={BRIGHTEST_REQUEST}>
        <p>
          The same list from the Arcosmos API, as JSON: every value with its uncertainty, and the G
          and BP − RP Gaia would have measured, estimated from Hipparcos's colors. Every request
          needs an API key (
          <Link to="/api-keys" className="text-nebula-soft hover:underline">
            get one free
          </Link>
          ).
        </p>
      </ListRequest>

      <ListSources catalogs={catalogs} />
    </ContentPage>
  );
}
