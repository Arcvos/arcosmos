import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { GitHubMark } from "#/components/brand/GitHubMark";
import { LINK_CLASS, List, Section } from "#/components/sources/SourcePage";
import { Button } from "#/components/ui/button";
import { SOURCE_REPO, pageHead, siteUrl } from "#/lib/site";
import { aboutGraph } from "#/lib/structured-data";

// What Arcosmos is, and why it was started. The wording is the owner's, drafted to be edited:
// change it freely, but keep the overview at the top to two or three sentences, opening with
// what the site always calls Arcosmos (SITE_SUMMARY in lib/site.ts).
export const Route = createFileRoute("/about")({
  head: () =>
    pageHead({
      title: "About | Arcosmos",
      description:
        "Arcosmos is one API for astronomical data, bringing Gaia, SIMBAD, VizieR and the NASA Exoplanet Archive together so the public record of the sky is easy to reach. Why Austin Davis started it, and what it holds to.",
      canonical: siteUrl("/about"),
      structuredData: aboutGraph(),
    }),
  component: AboutPage,
});

function AboutPage() {
  return (
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />

      <div className="gutter mx-auto max-w-3xl">
        <header className="flex flex-col items-start gap-5 pt-[clamp(3rem,10svh,6rem)] pb-4">
          <h1 className="font-display text-[clamp(2rem,5vw,3.5rem)] leading-[0.95] font-black text-balance font-stretch-125% uppercase">
            The sky's data, within reach
          </h1>
          <p className="max-w-[62ch] text-lg leading-relaxed text-foreground/85">
            Arcosmos is one API for astronomical data. It brings the most-used catalogs (ESA's Gaia,
            SIMBAD, VizieR and the NASA Exoplanet Archive) together: ask for a star by name and its
            measurements come back in one consistent shape, each with its uncertainty and the
            catalog it came from. The free apps on this site are built on that same API, so anyone
            can explore the data without writing a single query.
          </p>
        </header>

        <div className="mt-14 flex flex-col gap-14">
          <Section id="story" title="How it started">
            <p>
              I'm Austin Davis. I'm a professional software developer, and writing software has
              always been the thing I'm good at. But since I was young, my real passion has been
              space: how big it is, and how much of it we've actually measured.
            </p>
            <p>
              So I set out to put the two together and build a map of the galaxy as a web app, every
              star drawn where it really is. I assumed the hard part would be the drawing. It
              wasn't.
            </p>
            <p>
              The data is all public. Gaia alone has measured nearly two billion stars, and archives
              like SIMBAD and the NASA Exoplanet Archive hold decades of astronomers' work. Reaching
              it was another matter. I had to learn ADQL, the query language the archives speak, and
              then each archive's own tables and column names. I had to work out which catalog held
              what I needed, why one star goes by dozens of names, which release a number came from,
              why two catalogs disagreed, and how to stitch it all together without losing the error
              bars along the way.
            </p>
            <blockquote className="my-2 border-l-2 border-nebula pl-5 font-display text-[clamp(1.15rem,2.4vw,1.45rem)] leading-snug font-bold text-balance text-foreground font-stretch-112%">
              To build an astronomy app, I'd first had to become an astrophysicist.
            </blockquote>
            <p>
              And I wasn't the only one at that wall. Students, teachers, developers and researchers
              outside the big archives all pay the same price before they can ask their first
              question. That's what Arcosmos is for: the tool I wish I'd had, which puts the sky's
              data in one place, in one shape, and makes it easy to reach.
            </p>
            <p>
              The map I set out to build is here now too. The{" "}
              <Link to="/apps/neighborhood" className={LINK_CLASS}>
                stellar neighborhood
              </Link>{" "}
              draws over 300,000 stars around the Sun in 3D, from the same API anyone can use.
            </p>
          </Section>

          <Section id="what" title="What Arcosmos does">
            <p>
              Arcosmos hosts the most-used public catalogs on its own servers and does the work that
              sits between a question and its answer: finding which catalog holds it, matching one
              object's many names across catalogs, and putting every value in the same units and
              format. Every source in Gaia DR3 and DR4 is hosted, along with SIMBAD's objects and
              names, the NASA Exoplanet Archive, and a growing set of VizieR catalogs.
            </p>
            <p>
              You don't need to know which database holds the answer. Ask for "Proxima Centauri",
              "TRAPPIST-1 e" or a Gaia source id, and the{" "}
              <Link to="/docs/api" className={LINK_CLASS}>
                API
              </Link>{" "}
              finds the object and gives back what's known about it. Developers and researchers call
              it from code; everyone else can use the{" "}
              <Link to="/apps" className={LINK_CLASS}>
                apps
              </Link>{" "}
              to look up an object, fly through the stars near the Sun, compare the sizes of stars
              and planets, or explore an H–R diagram.
            </p>
          </Section>

          <Section id="principles" title="What it holds to">
            <List>
              <li>
                <strong className="font-semibold text-foreground">Accuracy comes first.</strong>{" "}
                Uncertainties are never dropped or rounded away, and a value Arcosmos computes
                itself is marked as derived, with its method and inputs.
              </li>
              <li>
                <strong className="font-semibold text-foreground">Every value is traceable</strong>{" "}
                to the catalog and release it came from, so results can be reproduced and every
                source gets its credit.
              </li>
              <li>
                <strong className="font-semibold text-foreground">
                  Public data stays accessible.
                </strong>{" "}
                The apps are free, and paid plans pay for infrastructure and higher limits, never
                for the data itself.
              </li>
              <li>
                <strong className="font-semibold text-foreground">
                  It builds on the archives, not against them.
                </strong>{" "}
                ESA, CDS and NASA do the hard scientific work. Arcosmos uses their standards and
                names them, with their licenses and citations, in every answer. The{" "}
                <Link to="/sources" className={LINK_CLASS}>
                  data sources
                </Link>{" "}
                pages say how to credit each.
              </li>
            </List>
          </Section>

          <Section id="open-source" title="Open source">
            <p>
              Arcosmos's code is on GitHub. The libraries for using the API are permissively
              licensed, and the API, the website and the data pipeline are under the AGPL. The
              catalogs keep their own licenses.
            </p>
            <Button asChild variant="outline" size="lg" className="h-11 self-start px-4">
              <a href={SOURCE_REPO}>
                <GitHubMark />
                Arcvos/arcosmos on GitHub
              </a>
            </Button>
          </Section>

          <Section id="contact" title="Get in touch">
            <p>
              Arcosmos is young, and it's shaped by the people who use it. Whether you're a
              researcher, a teacher, a student or a developer, I'd like to hear what you'd use it
              for, what's missing, and anything that looks wrong.
            </p>
            <Button asChild size="lg" className="h-11 self-start px-4">
              <Link to="/contact">
                Write to me
                <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          </Section>
        </div>
      </div>
    </main>
  );
}
