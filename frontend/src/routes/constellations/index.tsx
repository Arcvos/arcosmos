import { Link, createFileRoute } from "@tanstack/react-router";
import { FIGURES, type Figure } from "#/components/apps/constellations/figures";
import { designationLabel } from "#/components/apps/constellations/names";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { ListNotes } from "#/components/lists/ListParts";
import { listGraph } from "#/components/lists/lists";
import { listInProse } from "#/components/apps/head-text";
import { SHARE_IMAGES } from "#/lib/share-images";
import { pageHead, siteUrl } from "#/lib/site";
import { LinkCard } from "#/components/ui/card";
import { LINK_PANEL } from "#/components/ui/looks";

// Every constellation the viewer draws, each linking to its page (/constellations/orion).
// Written from the figures alone (figures.ts), so it asks the API for nothing.
export const Route = createFileRoute("/constellations/")({
  head: () =>
    pageHead({
      title: `Constellations: ${FIGURES.length} star patterns, their stars and their names | Arcosmos`,
      description: `${FIGURES.length} of the best-known constellations, from ${listInProse(FIGURES.slice(0, 2).map((f) => f.name))} to the Southern Cross: what each name means, and a chart of the stars that draw it, each a click away from its distance, type and size.`,
      canonical: siteUrl("/constellations"),
      structuredData: listGraph("/constellations"),
      image: SHARE_IMAGES.constellations,
    }),
  component: ConstellationsIndex,
});

/** A figure's brightest stars, brightest first, as designations are printed (α Ori). */
function brightest(figure: Figure, count = 3) {
  return [...figure.stars]
    .sort((a, b) => a.mag - b.mag)
    .slice(0, count)
    .map((star) => designationLabel(star.id));
}

function ConstellationsIndex() {
  return (
    <ContentPage>
      <PageHeading eyebrow="Star lists" title="Constellations">
        <p>
          {FIGURES.length} of the best-known constellations, each drawn from its stars' positions in
          the Arcosmos API. Open one to see its figure, every star named, and pick a star for its
          distance, type and size.
        </p>
      </PageHeading>

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {FIGURES.map((figure) => (
          <li key={figure.key} className="flex">
            <Link to="/constellations/$key" params={{ key: figure.key }} className={LINK_PANEL}>
              <LinkCard
                as="h2"
                title={
                  <>
                    {figure.name}{" "}
                    <span className="text-sm font-normal text-muted-foreground">{figure.abbr}</span>
                  </>
                }
              >
                {figure.meaning.charAt(0).toUpperCase() + figure.meaning.slice(1)}.
                <span className="mt-1 block text-xs">
                  {figure.stars.length} stars, brightest {brightest(figure).join(", ")}
                </span>
              </LinkCard>
            </Link>
          </li>
        ))}
      </ul>

      <ListNotes title="About the figures">
        <p>
          A constellation's figure, which stars are joined into the shape, is a convention: the
          International Astronomical Union defines only each constellation's boundaries on the sky.
          These figures are the common Western ones, drawn by hand. Each star's position, and
          everything shown when it's picked, comes from the API; the magnitudes that size the drawn
          stars are SIMBAD's.
        </p>
      </ListNotes>
    </ContentPage>
  );
}
