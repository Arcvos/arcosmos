import { Link, createFileRoute } from "@tanstack/react-router";
import { ObjectLink, ReferenceLink } from "#/components/apps/parts";
import { SIZES_HOME } from "#/components/apps/sizes/examples";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import {
  ListNotes,
  ListRequest,
  ListSources,
  ListTable,
  ListUnreachable,
} from "#/components/lists/ListParts";
import { listGraph } from "#/components/lists/lists";
import { Badge } from "#/components/ui/badge";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { listInProse } from "#/components/apps/head-text";
import { SHARE_IMAGES } from "#/lib/share-images";
import { pageHead, siteUrl } from "#/lib/site";
import { largestStars } from "#/server/lists";

const TITLE = "The Largest Stars";

type Data = Awaited<ReturnType<typeof largestStars>>;
type Row = Data["rows"][number];

// Well-known large stars (components/lists/large-stars.ts) ranked by the radius the lookup
// shows each, measured or published first, with how each is known.
export const Route = createFileRoute("/largest-stars")({
  loader: () => largestStars(),
  head: ({ loaderData }) => {
    const rows = loaderData?.rows ?? [];
    const top = rows.slice(0, 3).map((r) => r.object.canonical_name);
    const familiar = FAMILIAR.filter((name) =>
      rows.slice(3).some((r) => r.object.canonical_name === name),
    );
    return pageHead({
      title: "The largest known stars: ranked by radius, beside the Sun | Arcosmos",
      description: `The biggest stars by radius${top.length > 0 ? `, from ${listInProse(top)}${familiar.length > 0 ? ` down to ${listInProse(familiar)}` : ""}` : ""}: each one's size beside the Sun's, how it was measured and how uncertain it is, with a size comparison for every star.`,
      canonical: siteUrl("/largest-stars"),
      structuredData: listGraph("/largest-stars"),
      image: SHARE_IMAGES.largestStars,
    });
  },
  component: LargestStarsPage,
  errorComponent: () => <ListUnreachable title={TITLE} />,
});

/** Stars a reader knows by name, for the description when they are on the list. */
const FAMILIAR = ["Betelgeuse", "Rigel"];

/** How a radius is known, as its badge names it. */
const EVIDENCE: Record<Row["evidence"], string> = {
  measured: "Measured",
  published: "Published",
  estimated: "Estimated",
  inferred: "Inferred",
};

/** A radius in R☉ as the table prints it: the lookup's text, its uncertainty after it. */
function radiusOf(row: Row) {
  const value = row.text.value.replace(/ ?R☉$/, "");
  return row.text.uncertainty ? `${value} ${row.text.uncertainty}` : value;
}

function LargestStarsPage() {
  const { origin, rows, candidates, catalogs } = Route.useLoaderData();
  const first = rows[0];

  return (
    <ContentPage>
      <PageHeading eyebrow="Star lists" title={TITLE}>
        <p>
          The largest stars Arcosmos has a radius for, largest first, among {candidates} well-known
          large stars. R☉ is the Sun's radius, so a radius of 1,000 R☉ is a thousand times the
          Sun's.
          {first && (
            <>
              {" "}
              The largest here is {first.object.canonical_name}, at {radiusOf(first)} R☉ (
              {EVIDENCE[first.evidence].toLowerCase()} {first.how}).
            </>
          )}
        </p>
        <p>
          Each star links to a{" "}
          <Link {...SIZES_HOME} className="text-nebula-soft hover:underline">
            size comparison
          </Link>{" "}
          that draws it beside the Sun, to scale.
        </p>
      </PageHeading>

      <PageSection title="By radius">
        <ListTable>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10 text-right">#</TableHead>
              <TableHead>Star</TableHead>
              <TableHead className="text-right">Radius (R☉)</TableHead>
              <TableHead>How it's known</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, i) => (
              <TableRow key={row.object.id}>
                <TableCell className="text-right text-muted-foreground">{i + 1}</TableCell>
                <TableCell>
                  <div className="flex flex-col">
                    <ObjectLink object={row.object} />
                    {row.known && (
                      <span className="text-xs text-muted-foreground">{row.known}</span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">{radiusOf(row)}</TableCell>
                <TableCell>
                  <div className="flex flex-col items-start gap-1">
                    <Badge variant="secondary" className="text-[11px]">
                      {EVIDENCE[row.evidence]}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {row.how}
                      {row.reference && (
                        <>
                          {" "}
                          (<ReferenceLink reference={row.reference} />)
                        </>
                      )}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  {row.compare ? (
                    <Link
                      to="/compare/$pair"
                      params={{ pair: row.compare }}
                      className="text-xs whitespace-nowrap text-nebula-soft hover:underline"
                    >
                      Beside the Sun
                    </Link>
                  ) : (
                    <Link
                      to="/apps/sizes"
                      search={{ a: "Sun", b: row.object.id }}
                      className="text-xs whitespace-nowrap text-nebula-soft hover:underline"
                    >
                      Beside the Sun
                    </Link>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </ListTable>
      </PageSection>

      <ListNotes>
        <p>
          Each star's radius is the one its page leads with, by the best evidence it has.{" "}
          <strong className="font-medium text-foreground">Measured</strong>: from an angular
          diameter measured by interferometry or lunar occultation, and the star's parallax or
          distance. <strong className="font-medium text-foreground">Published</strong>: a paper's
          own radius, as the literature compilation or the NASA Exoplanet Archive gives it.{" "}
          <strong className="font-medium text-foreground">Estimated</strong>: from an angular
          diameter the JSDC catalog estimates from the star's magnitudes and spectral type.{" "}
          <strong className="font-medium text-foreground">Inferred</strong>: from a luminosity and a
          temperature one paper gives together, by the Stefan–Boltzmann law.
        </p>
        <p>
          Read the ranking loosely. Many of these radii overlap within their uncertainties, and a
          red supergiant has no sharp edge: its measured size depends on the wavelength, and its
          distance is often uncertain too. Stars next to each other in the list can't be told apart
          by size.
        </p>
        <p>
          This ranks a chosen set of famous large stars, not every star: Arcosmos can't yet sort all
          stars by size. Stars whose only radius is Gaia DR4's model estimate are left out, some
          famous hypergiants among them, since the model isn't made for supergiants.
        </p>
      </ListNotes>

      <ListRequest origin={origin} path="/objects/Betelgeuse">
        <p>
          Each star's radius is part of its object in the Arcosmos API. Its{" "}
          <code className="font-mono text-xs text-foreground/90">derived</code> field gives the
          radius the API works out, with the method and the measurements it used, and every
          published radius is among its measurements. Every request needs an API key (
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
