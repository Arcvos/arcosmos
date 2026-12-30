import { Link, type LinkProps } from "@tanstack/react-router";
import { APPS, appLink } from "#/components/apps/app-list";
import { Wordmark } from "#/components/brand/Wordmark";
import { STAR_LISTS } from "#/components/lists/lists";
import { DATA_SOURCES } from "#/components/sources/sources";
import { SOURCE_REPO } from "#/lib/site";

/** A page of the site (`to`, with its `params`), or a page elsewhere (`href`). */
type FooterLink = { title: string } & (
  | { to: LinkProps["to"]; params?: LinkProps["params"] }
  | { href: string }
);

const DEVELOPERS: FooterLink[] = [
  { title: "API reference", to: "/docs/api" },
  { title: "Guides", to: "/docs/guides" },
  { title: "Pricing", to: "/pricing" },
  { title: "Get an API key", to: "/api-keys" },
];

const ABOUT: FooterLink[] = [
  { title: "About Arcosmos", to: "/about" },
  { title: "Contact", to: "/contact" },
  { title: "Accessibility", to: "/accessibility" },
  // Google's sign-in review needs the home page to link the policy: the footer does, on
  // every page.
  { title: "Privacy policy", to: "/privacy" },
  { title: "Terms of service", to: "/terms" },
  { title: "Source on GitHub", href: SOURCE_REPO },
];

const FOOTER_LINK = "text-sm text-muted-foreground transition-colors hover:text-foreground";

/**
 * Every public page, as plain links on every page. The header's menus put their links on
 * the page only when opened, so without these a search engine reading the page would find
 * no way to the apps or the data sources.
 */
export function SiteFooter() {
  const columns: { title: string; to?: LinkProps["to"]; links: FooterLink[] }[] = [
    {
      title: "Apps",
      to: "/apps",
      links: APPS.map((app) => ({ title: app.title, ...appLink(app) })),
    },
    { title: "Star lists", links: STAR_LISTS },
    { title: "Data sources", to: "/sources", links: DATA_SOURCES },
    // No Labs (/labs) column for now: the header links it only under `vp dev`.
    { title: "Developers", to: "/docs/api", links: DEVELOPERS },
    { title: "About", to: "/about", links: ABOUT },
  ];

  return (
    <footer className="border-t bg-void">
      <div className="gutter mx-auto flex max-w-7xl flex-col gap-10 py-12">
        <nav
          aria-label="Site"
          className="grid gap-8 sm:grid-cols-2 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none"
        >
          {columns.map((column) => (
            <div key={column.title} className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold">
                {column.to ? (
                  <Link to={column.to} className="transition-colors hover:text-nebula-soft">
                    {column.title}
                  </Link>
                ) : (
                  column.title
                )}
              </h2>
              <ul className="flex flex-col gap-2">
                {column.links.map((link) => (
                  <li key={link.title}>
                    {"to" in link ? (
                      <Link to={link.to} params={link.params} className={FOOTER_LINK}>
                        {link.title}
                      </Link>
                    ) : (
                      <a href={link.href} className={FOOTER_LINK}>
                        {link.title}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="flex flex-col gap-3 border-t pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <Link to="/" aria-label="Arcosmos home" className="w-fit">
            <Wordmark className="text-xs" />
          </Link>
          {/* Every page says what Arcosmos is, in the site's own words (SITE_SUMMARY). */}
          <p>
            Arcosmos is one API for astronomical data, run by Arcvos LLC. Data from ESA's Gaia
            mission, CDS (SIMBAD and VizieR) and the NASA Exoplanet Archive, every value credited to
            its catalog.
          </p>
        </div>
      </div>
    </footer>
  );
}
