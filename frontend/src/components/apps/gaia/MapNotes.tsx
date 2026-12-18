// What the Gaia map shows and how far to trust it, under the frame: the rules for every star,
// where each picked star's own cautions are among its card's notes (StarDetails.tsx,
// FieldStarDetails.tsx). Kept short: it's the one thing on the page below the map.
import { Link } from "@tanstack/react-router";
import type { CatalogInfo } from "api/rpc";
import { CopyButton } from "#/components/apps/CopyButton";
import { PanelHeading } from "#/components/apps/parts";
import type { FieldSample } from "./field/octree";

/** The octree the app reads (FIELD_BASE), until its index says otherwise. */
const SERVED: FieldSample = {
  release: "Gaia DR4",
  maxDistancePc: 20_000,
  minParallaxOverError: 5,
  modelDistances: true,
};

const LINK = "text-foreground/85 underline underline-offset-2 hover:text-foreground";

/**
 * The catalogs whose values the map draws or the panel shows, besides the octree's Gaia
 * release: the nearby-stars table and its two sources, Hipparcos for the brightest stars,
 * SIMBAD for names and types, and the NASA Exoplanet Archive for planet counts. A picked
 * star's lookup brings more (JMDC's diameters, say), none of which the map shows.
 */
const SHOWN = new Set([
  "nearby-stars",
  "cns5",
  "gcns",
  "hipparcos",
  "simbad",
  "nasa-exoplanet-archive",
]);

/** The octree's release as a catalog id. */
const GAIA_CATALOG = { "Gaia DR3": "gaia-dr3", "Gaia DR4": "gaia-dr4" } as const;

function Note({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
    </div>
  );
}

export function MapNotes({
  sample,
  radius,
  catalogs,
}: {
  /** Which stars the octree holds, once its index loads. */
  sample: FieldSample | null;
  /** How far from the Sun the map's own stars reach, such as "20 ly". */
  radius: string;
  /** The catalogs the page's API calls drew on: only those the map shows are cited (SHOWN). */
  catalogs: CatalogInfo[];
}) {
  const s = sample ?? SERVED;
  const { release } = s;
  const dr4 = release === "Gaia DR4";
  const sigma = s.minParallaxOverError ?? 5;
  const within =
    s.maxDistancePc != null
      ? ` within ${s.maxDistancePc.toLocaleString("en-US")} pc of the Sun`
      : "";
  const epoch = dr4 ? "J2017.5" : "J2016.0";
  const cited = catalogs.filter((c) => SHOWN.has(c.id) || c.id === GAIA_CATALOG[release]);

  return (
    <section className="flex flex-col gap-5">
      <PanelHeading>What the map shows, and how far to trust it</PanelHeading>
      <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
        <Note title="What's drawn">
          Every star {release} can place{within}. Within {radius} of the Sun, the stars come from
          the API&rsquo;s nearby-stars catalogs (CNS5 and GCNS) instead, which give them names and
          planets. The sky&rsquo;s brightest stars, to Hipparcos magnitude 3, come from Hipparcos
          wherever they are, since stars that bright saturate Gaia&rsquo;s detectors. Gaia&rsquo;s
          copies of all of these are hidden, so no star is drawn twice. The Sun is in no catalog: it
          is drawn by Casagrande &amp; VandenBerg (2018)&rsquo;s magnitude and color.
        </Note>

        <Note title="Not every star shows at once">
          The map streams the stars brightest first as seen from the camera, about two million at a
          time (fewer on a phone), and fades out those fainter than where that budget ends, around G
          10 near the Sun. So faint stars, red dwarfs most of all, appear only as you fly close to
          them, and a picked star past the cutoff shows only its ring.
        </Note>

        <Note title="Distances, and how sure they are">
          {s.modelDistances ? (
            <>
              A star is placed at 1000 / its parallax, less ESA&rsquo;s zero-point, wherever that
              parallax is at least {sigma} times its error. Any other star is placed by
              GSP-Phot&rsquo;s model distance, an estimate from its spectrum, parallax and
              photometry that leans on a prior.
            </>
          ) : (
            <>
              A star is placed at 1000 / its parallax, with no zero-point correction, and only where
              that parallax is at least {sigma} times its error.
            </>
          )}{" "}
          The brightest stars are placed at the distance their own pages give: a published
          paper&rsquo;s from the literature compilation where it has one (Betelgeuse&rsquo;s), else
          SIMBAD&rsquo;s parallax, else the most precise, so not always Hipparcos&rsquo;s. Each is
          drawn as a point, with no error bars: a star whose distance is uncertain by 10% could lie
          10% nearer or farther along its line of sight. Pick a star and its card&rsquo;s notes say
          how it was placed, and flag a model distance, an error over 10%, a poor astrometric fit
          (RUWE over 1.4), and what ESA marks unreliable.
        </Note>

        <Note title="The values on a star's card">
          Values a catalog publishes are printed as published. At a glance, an error is cut to two
          digits, and a value with far more digits than its error supports is rounded to it:
          &ldquo;All values&rdquo; gives both in full. Values the API derives, such as a distance
          from a parallax, are rounded to their uncertainty: hover one for the value as computed and
          where it comes from. A Gaia field star&rsquo;s values come from the map&rsquo;s compact
          copy of {release}, which keeps flags rather than errors, so they&rsquo;re rounded as they
          merit; &ldquo;Full page&rdquo; opens its full record. Positions are as published, at each
          catalog&rsquo;s epoch ({epoch} for {release}, J1991.25 for Hipparcos), with no proper
          motion applied.
        </Note>

        <Note title="Types marked as estimates">
          About half the stars a pick lands on have no measured spectral type. For those the card
          gives Arcosmos&rsquo;s own estimate (&ldquo;Likely a red giant&rdquo;), and draws the star
          by it, from its place on an H&ndash;R diagram: its color and absolute magnitude from Gaia,
          less the dust GSP-Phot estimates in front of it. Tried on stars whose types SIMBAD lists,
          it told giants from dwarfs rightly for 97 in 100. Neighboring kinds run into each other,
          so a class may be off by one, and hot stars get a class alone, since their dwarfs and
          giants lie too close together. A star whose place could mean several things, or whose
          color is mixed with a brighter neighbor&rsquo;s, is left as &ldquo;Star&rdquo;.
        </Note>

        <Note title="What may be matched wrongly">
          {dr4 && (
            <>
              Field stars are named, and the map&rsquo;s own stars hidden from the field, through
              Gaia DR4&rsquo;s own match to DR3 and so to SIMBAD: a probable match rather than a
              certain one, so a name or a hidden duplicate can occasionally be wrong.{" "}
            </>
          )}
          Gaia&rsquo;s copies of the brightest stars are hidden by direction, any star within
          90&Prime; and no more than 1.5 magnitudes fainter, so a close pair Hipparcos measured as
          one star can lose both of Gaia&rsquo;s stars (Acamar, &beta; Mus), and a fainter companion
          stays. The brightest stars&rsquo; G and colors are estimates from Hipparcos photometry,
          and the farthest of them have uncertain parallaxes; a few, such as Alnilam, can&rsquo;t be
          placed at all. A search flies only to a star the map can place, and says why when it
          can&rsquo;t.
        </Note>

        <Note title="The sky behind the stars">
          Near the Sun, the backdrop is{" "}
          <a
            href="https://sci.esa.int/web/gaia/-/the-colour-of-the-sky-from-gaia-s-early-data-release-3-equirectangular-projection"
            className={LINK}
          >
            Gaia&rsquo;s map of the sky
          </a>{" "}
          (ESA/Gaia/DPAC,{" "}
          <a href="https://creativecommons.org/licenses/by-sa/3.0/igo/" className={LINK}>
            CC BY-SA 3.0 IGO
          </a>
          ; acknowledgement A. Moitinho), in the direction each part of it lies. Zoomed out, the
          Milky Way is a model, since no picture of it from outside exists: the Sun 8.15 kpc from
          its center and 20.8 pc above its plane, the spiral arms Reid et al. (2019)&rsquo;s fits to
          maser parallaxes, continued where their data ends, and the bar and disk after
          Bland-Hawthorn &amp; Gerhard (2016). Only the stars are measured.
        </Note>
      </div>

      <div className="flex flex-col gap-3 border-t border-border/60 pt-5">
        <p className="max-w-[80ch] text-sm leading-relaxed text-muted-foreground">
          The stars are {release}&rsquo;s (ESA/Gaia/DPAC, CC BY-NC 3.0 IGO; see{" "}
          <Link to="/sources/gaia" className={LINK}>
            Gaia
          </Link>
          ), with CNS5, GCNS and Hipparcos, which Arcosmos hosts from{" "}
          <Link to="/sources/vizier" className={LINK}>
            VizieR
          </Link>
          . The catalogs the map and its stars&rsquo; cards draw on, and how to cite them:
        </p>
        <ul className="flex flex-col gap-1.5">
          {cited.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
              <span className="text-foreground/90">{c.name}</span>
              {c.release && (
                <span className="font-mono text-[11px] text-muted-foreground">{c.release}</span>
              )}
              {c.license && <span className="text-[13px] text-muted-foreground">{c.license}</span>}
              {c.citation && <CopyButton text={c.citation} label="Copy citation" />}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
