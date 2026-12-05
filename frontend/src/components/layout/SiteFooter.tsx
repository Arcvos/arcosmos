import { Link, type LinkProps } from "@tanstack/react-router";
import { APPS } from "#/components/apps/app-list";
import { Wordmark } from "#/components/brand/Wordmark";
import { STAR_LISTS } from "#/components/lists/lists";
import { DATA_SOURCES } from "#/components/sources/sources";
import { LAB_IDS } from "#/lib/lab-ids";

interface FooterLink {
  title: string;
  to: LinkProps["to"];
}

const DEVELOPERS: FooterLink[] = [
  { title: "API reference", to: "/docs/api" },
  { title: "Guides", to: "/docs/guides" },
  { title: "Pricing", to: "/pricing" },
  { title: "Get an API key", to: "/api-keys" },
];

/**
 * Every public page, as plain links on every page. The header's menus put their links on
 * the page only when opened, so without these a search engine reading the page would find
 * no way to the apps or the data sources.
 */
export function SiteFooter() {
  const columns: { title: string; to?: LinkProps["to"]; links: FooterLink[] }[] = [
    { title: "Apps", to: "/apps", links: APPS },
    { title: "Star lists", links: STAR_LISTS },
    { title: "Data sources", to: "/sources", links: DATA_SOURCES },
    // A clone of the public repo has no labs (lib/labs.ts), so no Classroom to link to.
    ...(LAB_IDS.length > 0
      ? [
          {
            title: "Classroom",
            to: "/labs" as const,
            links: [{ title: "Labs on real data", to: "/labs" as const }],
          },
        ]
      : []),
    { title: "Developers", to: "/docs/api", links: DEVELOPERS },
  ];

  return (
    <footer className="border-t border-border/60 bg-void">
      <div className="gutter mx-auto flex max-w-7xl flex-col gap-10 py-12">
        <nav
          aria-label="Site"
          className="grid gap-8 sm:grid-cols-2 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none"
        >
          {columns.map((column) => (
            <div key={column.title} className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                {column.to ? (
                  <Link to={column.to} className="hover:text-foreground">
                    {column.title}
                  </Link>
                ) : (
                  column.title
                )}
              </h2>
              <ul className="flex flex-col gap-2">
                {column.links.map((link) => (
                  <li key={link.title}>
                    <Link
                      to={link.to}
                      className="text-sm text-foreground/75 transition-colors hover:text-foreground"
                    >
                      {link.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="flex flex-col gap-3 border-t border-border/60 pt-6 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <Link to="/" aria-label="Arcosmos home" className="w-fit">
            <Wordmark className="text-[0.8rem]" />
          </Link>
          <p>
            Data from ESA's Gaia mission, CDS (SIMBAD and VizieR) and the NASA Exoplanet Archive,
            every value credited to its catalog.
          </p>
        </div>
      </div>
    </footer>
  );
}
