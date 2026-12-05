import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { AppCards } from "#/components/apps/AppCards";
import { Flythrough } from "#/components/home/Flythrough";
import { Hero } from "#/components/home/Hero";
import { pageHead, siteUrl } from "#/lib/site";
import { siteGraph } from "#/lib/structured-data";

export const Route = createFileRoute("/")({
  head: () =>
    pageHead({
      title: "Arcosmos | Ask the sky by name",
      description:
        "Look up stars and exoplanets by name. Arcosmos puts Gaia, SIMBAD, VizieR and the NASA Exoplanet Archive behind one API, with every value traced to its source.",
      canonical: siteUrl("/"),
      structuredData: siteGraph(),
    }),
  component: Home,
});

function Home() {
  return (
    <main>
      <Hero />
      <Flythrough />
      <AppsSection />
    </main>
  );
}

/** The free apps, each a link: what a visitor can do here without writing any code. */
function AppsSection() {
  return (
    <section aria-labelledby="apps-heading" className="bg-void">
      <div className="gutter mx-auto flex max-w-5xl flex-col gap-8 py-[clamp(4rem,12svh,8rem)]">
        <div className="flex max-w-3xl flex-col gap-4">
          <h2
            id="apps-heading"
            className="font-display text-[clamp(1.75rem,3.6vw,3rem)] leading-[0.95] font-black text-balance font-stretch-125% uppercase"
          >
            Explore the Sky
          </h2>
          <p className="text-lg leading-relaxed text-foreground/85">
            Free apps built on the same API, on real catalog data: compare the sizes of stars, fly
            through 3D maps of the stars around the Sun, and explore the Hertzsprung–Russell
            diagram.
          </p>
        </div>
        <AppCards />
        <Link
          to="/apps"
          className="flex w-fit items-center gap-2 text-sm font-medium text-foreground/85 hover:text-foreground"
        >
          Every app on one page
          <ArrowRightIcon className="size-4" />
        </Link>
      </div>
    </section>
  );
}
