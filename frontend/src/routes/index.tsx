import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import { AppCards } from "#/components/apps/AppCards";
import { Flythrough } from "#/components/home/Flythrough";
import { Hero } from "#/components/home/Hero";
import { TryIt } from "#/components/home/TryIt";
import { HOME_DESCRIPTION, HOME_TITLE, pageHead, siteUrl } from "#/lib/site";
import { siteGraph } from "#/lib/structured-data";
import { LINK } from "#/components/ui/looks";

export const Route = createFileRoute("/")({
  head: () =>
    pageHead({
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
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
      <TryIt />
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
          <h2 id="apps-heading" className="heading text-3xl">
            Explore the sky
          </h2>
          <p className="text-lg leading-relaxed text-foreground/85">
            Free apps built on the same API, on real catalog data: compare the sizes of stars, fly
            through a 3D map of the Milky Way, and explore the Hertzsprung–Russell diagram.
          </p>
        </div>
        <AppCards />
        <Link
          to="/apps"
          className={cn(LINK, "flex w-fit items-center gap-1.5 text-md font-semibold")}
        >
          Every app on one page
          <ArrowRightIcon className="size-4" />
        </Link>
      </div>
    </section>
  );
}
