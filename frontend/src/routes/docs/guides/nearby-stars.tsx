import { Link, createFileRoute } from "@tanstack/react-router";
import { CodeBox } from "#/components/docs/CodeBox";
import { Answer, Example, GuidePage } from "#/components/docs/guides/GuidePage";
import { guideHead } from "#/components/docs/guides/guides";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK } from "#/components/ui/looks";

const TO = "/docs/guides/nearby-stars";

export const Route = createFileRoute("/docs/guides/nearby-stars")({
  head: () => guideHead(TO),
  component: NearbyStars,
});

// Trimmed from GET /objects/Sun/nearby?radius=10 ly, 2026-12-05.
const RIGEL_KENTAURUS = {
  object: {
    id: "be1cf0cb-b9e3-46f9-a713-42b197a2655f",
    canonical_name: "Rigel Kentaurus",
    object_type: "star",
    matched_by: "catalog_record",
  },
  designations: { cns5: 3627, gj: "559", component: "AB", hip: 71683, gaia_dr3: null },
  position: {
    ra: 219.9204081301028,
    dec: -60.83514521897498,
    unit: "deg",
    frame: "ICRS",
    epoch: 1991.25,
  },
  parallax: {
    value: 754.8099975585938,
    unit: "mas",
    uncertainty: { kind: "symmetric", value: 4.11 },
  },
  distance: {
    value: 1.3248367181601524,
    unit: "pc",
    uncertainty: { kind: "symmetric", value: 0.007213840475417842 },
  },
  distance_from_sun: {
    value: 1.3248367181601524,
    unit: "pc",
    uncertainty: { kind: "symmetric", value: 0.007213840475417842 },
  },
  planet_count: 0,
  photometry: {
    g_mag: null,
    bp_rp: null,
    absolute_g_mag: null,
    g_mag_from_hip: {
      value: -0.15340459131661227,
      unit: "mag",
      uncertainty: { kind: "symmetric", value: 0.0945361778140068 },
    },
  },
  source: { catalog: "cns5", release: "2026-11-11", record: "3627" },
};

const ARROW_TS = `import { tableFromIPC } from "apache-arrow";

const response = await astro.stars.all();
const table = tableFromIPC(new Uint8Array(await response.arrayBuffer()));
console.log(table.numRows); // 332004`;

const ARROW_PYTHON = `import pyarrow as pa

table = pa.ipc.open_stream(astro.stars.all()).read_all()
print(table.num_rows)  # 332004`;

function NearbyStars() {
  return (
    <GuidePage
      to={TO}
      lead={
        <p>
          The Sun's neighbors are a table of their own: the Fifth Catalogue of Nearby Stars (CNS5)
          and Gaia's Catalogue of Nearby Stars (GCNS), about 332,000 stars out to about 100 parsecs,
          searched in three dimensions. Find every star within a distance of a star or of any point,
          measure the distance between two stars, or search the table by brightness and color.
        </p>
      }
    >
      <PageSection id="around-a-star" title="The stars around a star">
        <Example name="nearby" />
        <p>
          <Code>GET /objects/{"{identifier}"}/nearby</Code> lists the stars within a radius of an
          object, nearest first, in pages of up to 1,000. Each gives its <Code>distance</Code> from
          the target and its <Code>distance_from_sun</Code>, each with an uncertainty carried
          through from the parallaxes. <Code>metadata.center</Code> names the target's own row, the
          search's center. Name a planet and the search is around its star.
        </p>
        <Answer value={RIGEL_KENTAURUS} caption="One star of the answer, trimmed" />
        <p>
          Rigel Kentaurus, α Centauri A and B together, is too bright for Gaia to measure, so it has
          no Gaia G. Its <Code>g_mag_from_hip</Code> is CNS5's G from Hipparcos, kept apart from
          Gaia's so no one mistakes it for a Gaia measurement. With <Code>has_planets=true</Code>,
          only stars with known planets are listed:
        </p>
        <Example name="nearbyHosts" />
      </PageSection>

      <PageSection id="around-a-point" title="Around a point in space">
        <p>
          <Code>GET /sky/nearby</Code> does the same around any point: a direction (<Code>ra</Code>{" "}
          and <Code>dec</Code>, ICRS degrees) and a <Code>distance</Code> from the Sun. Here, 2 pc
          around the place Sirius is:
        </p>
        <Example name="skyNearby" />
      </PageSection>

      <PageSection id="distance" title="The distance between two stars">
        <Example name="distance" />
        <p>
          The distance comes from each star's position and parallax, with its uncertainty carried
          through. The answer gives both stars as they were found, with their own distances from the
          Sun.
        </p>
      </PageSection>

      <PageSection id="search" title="Search the table">
        <p>
          <Code>GET /stars</Code> searches the whole table, with any of these bounds:
        </p>
        <List>
          <li>
            <Code>distance_min</Code>, <Code>distance_max</Code>: from the Sun.
          </li>
          <li>
            <Code>g_mag_min</Code>, <Code>g_mag_max</Code>: apparent Gaia G, in <Code>mag</Code>.
          </li>
          <li>
            <Code>absolute_g_mag_min</Code>, <Code>absolute_g_mag_max</Code>: G at 10 pc, computed
            from G and the parallax, with its uncertainty, and no correction for dust.
          </li>
          <li>
            <Code>bp_rp_min</Code>, <Code>bp_rp_max</Code>: the BP − RP color, blue to red.
          </li>
          <li>
            <Code>parallax_over_error_min</Code>: <Code>10</Code> keeps parallaxes known to 10%.
          </li>
          <li>
            <Code>has_planets=true</Code>.
          </li>
        </List>
        <p>
          It sorts by <Code>distance</Code>, <Code>g_mag</Code>, <Code>absolute_g_mag</Code> or{" "}
          <Code>bp_rp</Code>. Faint and blue picks out the white dwarfs:
        </p>
        <Example name="whiteDwarfs" />
      </PageSection>

      <PageSection id="coverage" title="What the table covers">
        <p>
          CNS5 and GCNS reach about 100 parsecs, about 326 light-years. A star beyond them, or one
          they lack, is a 422 <Code>outside_coverage</Code> on the 3D routes. Farther out,{" "}
          <Link to="/docs/guides/gaia" hash="cone" className={LINK}>
            Gaia's cone search
          </Link>{" "}
          with a parallax bound searches in depth.
        </p>
        <Note>
          The stars too bright for Gaia, among them Sirius A, Vega, Altair and Procyon, carry CNS5's
          G and G − RP from Hipparcos (<Code>g_mag_from_hip</Code>, <Code>g_rp_from_hip</Code>) in
          place of Gaia's, and no bound or sort reads those. About a thousand rows, mostly brown
          dwarfs and faint companions, have no G of either kind.
        </Note>
      </PageSection>

      <PageSection id="every-star" title="Every star at once">
        <p>
          For a map or a bulk match, <Code>GET /stars/all</Code> is the whole table in one response:
          332,004 rows as an Apache Arrow stream, about 25 MB, which counts as one request. Its
          columns are a position in space (x, y, z in parsecs), color, absolute G, parallax over
          error, planet count, catalog numbers and each star's name, and each column's metadata
          gives its unit.
        </p>
        <CodeBox code={ARROW_TS} lang="ts" label="Copy the TypeScript" />
        <CodeBox code={ARROW_PYTHON} lang="python" label="Copy the Python" />
        <p>
          The{" "}
          <Link to="/apps/neighborhood" className={LINK}>
            stellar neighborhood
          </Link>{" "}
          map draws its "All" view from it.
        </p>
      </PageSection>
    </GuidePage>
  );
}
