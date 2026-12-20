import { Link, createFileRoute } from "@tanstack/react-router";
import { cn } from "cn";
import {
  formatPublished,
  formatValue,
  lightYearsText,
  objectTypeLabel,
} from "#/components/apps/format";
import { ObjectLink } from "#/components/apps/parts";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import {
  ListNotes,
  ListRequest,
  ListSources,
  ListTable,
  ListUnreachable,
  lightYearsAbout,
} from "#/components/lists/ListParts";
import { LIST_LENGTH, NEAREST_REQUEST, listGraph } from "#/components/lists/lists";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { SHARE_IMAGES } from "#/lib/share-images";
import { pageHead, siteUrl } from "#/lib/site";
import { nearestStars } from "#/server/lists";
import { LINK } from "#/components/ui/looks";
import { FINE_PRINT } from "#/components/ui/facts";

const TITLE = "The nearest stars";

type Data = Awaited<ReturnType<typeof nearestStars>>;
type Row = Data["rows"][number];

// The stars nearest the Sun, as the nearby-stars table lists them (GET /stars by distance).
export const Route = createFileRoute("/nearest-stars")({
  loader: () => nearestStars(),
  head: ({ loaderData }) => {
    const first = loaderData?.rows[0];
    const last = loaderData?.rows.at(-1);
    const span =
      first && last
        ? `, from ${nameOf(first)} at ${lightYearsAbout(first.distance)} light-years out to ${lightYearsAbout(last.distance)} light-years`
        : "";
    return pageHead({
      title: `The nearest stars to the Sun: the ${LIST_LENGTH} closest, with distances | Arcosmos`,
      description: `The ${LIST_LENGTH} stars and brown dwarfs nearest the Sun${span}: each one's distance from its parallax, its Gaia magnitude and its known planets.`,
      canonical: siteUrl("/nearest-stars"),
      structuredData: listGraph("/nearest-stars"),
      image: SHARE_IMAGES.nearestStars,
    });
  },
  component: NearestStarsPage,
  errorComponent: () => <ListUnreachable title={TITLE} />,
});

/** A row's name: its object's, else its CNS5 number. */
function nameOf(row: Row) {
  return row.object?.canonical_name ?? `CNS5 ${row.cns5}`;
}

function NearestStarsPage() {
  const { origin, rows, total, catalogs } = Route.useLoaderData();
  const first = rows[0];
  const last = rows.at(-1);
  const hosts = rows.filter((r) => r.planets > 0).length;

  return (
    <ContentPage>
      <PageHeading eyebrow="Star lists" title={TITLE}>
        <p>
          The {LIST_LENGTH} stars and brown dwarfs nearest the Sun, nearest first.
          {first && last && (
            <>
              {" "}
              The nearest, {nameOf(first)}, is {lightYearsAbout(first.distance)} light-years away;
              the {LIST_LENGTH}th, {nameOf(last)}, {lightYearsAbout(last.distance)} light-years.
            </>
          )}{" "}
          {hosts} of them have known planets.
        </p>
        <p>
          Each distance is worked out from the star's parallax, its yearly shift against the distant
          sky, and rounded to its uncertainty. The{" "}
          <Link to="/apps/hr" className={LINK}>
            H–R diagram
          </Link>{" "}
          plots the {total.toLocaleString("en-US")} stars of the table these come from, out to about
          100 parsecs, and each star's own page lists the stars nearest it.
        </p>
      </PageHeading>

      <PageSection title={`The ${LIST_LENGTH} nearest`}>
        <ListTable>
          <TableHeader>
            <TableRow>
              <TableHead numeric className="w-10">
                #
              </TableHead>
              <TableHead>Star</TableHead>
              <TableHead numeric>Distance (light-years)</TableHead>
              <TableHead numeric>Parallax (mas)</TableHead>
              <TableHead numeric>G (mag)</TableHead>
              <TableHead numeric>Planets</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, i) => (
              <TableRow key={row.key}>
                <TableCell numeric className="text-muted-foreground">
                  {i + 1}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col">
                    {row.object ? <ObjectLink object={row.object} /> : <span>{nameOf(row)}</span>}
                    <span className="text-xs text-muted-foreground">
                      {objectTypeLabel(row.object?.object_type ?? null)}
                    </span>
                  </div>
                </TableCell>
                <TableCell numeric>{lightYearsText(row.distance)}</TableCell>
                <TableCell numeric className="text-muted-foreground">
                  {row.parallax ? formatPublished(row.parallax) : "—"}
                </TableCell>
                <TableCell numeric>
                  {row.g !== null ? (
                    formatValue(row.g)
                  ) : row.gFromHip !== null ? (
                    <span title="Estimated by CNS5 from Hipparcos: the star is too bright for Gaia's G">
                      {formatValue(row.gFromHip)}†
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell numeric>
                  {row.planets > 0 && row.object ? (
                    <ObjectLink object={row.object} to="/apps/system">
                      {row.planets}
                    </ObjectLink>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </ListTable>
        <p className={cn(FINE_PRINT, "max-w-3xl")}>
          † G estimated from Hipparcos's measurements by the CNS5 catalog, for stars too bright for
          Gaia's own. A dash: no G of either kind, as for most brown dwarfs, too faint in Gaia's
          band.
        </p>
      </PageSection>

      <ListNotes>
        <p>
          The list is the first rows of Arcosmos's nearby-stars table, which joins the Fifth
          Catalogue of Nearby Stars (CNS5) and the Gaia Catalogue of Nearby Stars out to about 100
          parsecs. Each row is one of the catalog's entries, so a close pair measured as one is one
          row: Rigel Kentaurus is α Centauri A and B together, and Luhman 16 is two brown dwarfs.
        </p>
        <p>
          A distance is 1 over the parallax, and its uncertainty the parallax's, carried through to
          first order. Parallaxes and magnitudes are printed as the catalog publishes them. Planet
          counts are the NASA Exoplanet Archive's.
        </p>
      </ListNotes>

      <ListRequest origin={origin} path={NEAREST_REQUEST}>
        <p>
          The same list from the Arcosmos API, as JSON: every value with its uncertainty, unit and
          catalog record. The table's first row is the Sun's own, at distance zero, which this page
          leaves out. Every request needs an API key (
          <Link to="/api-keys" className={LINK}>
            get one free
          </Link>
          ).
        </p>
      </ListRequest>

      <ListSources catalogs={catalogs} />
    </ContentPage>
  );
}
