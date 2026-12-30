// The labs' host's header and footer (lib/hosts.ts): the root draws them in place of the
// site's, on every page there that neither takes the whole window nor draws a header of its
// own (the dashboard's is ClassroomPage). Nothing of the site's menus, which are for the
// API's users: the labs' home, the account menu, which offers instructors their classes, and
// a line back to Arcosmos.
import { Link } from "@tanstack/react-router";
import { HomeLink } from "#/components/brand/HomeLink";
import { AccountMenu } from "#/components/layout/AccountMenu";
import { HEADER_BAR, useScrolled } from "#/components/layout/SiteHeader";
import { LINK } from "#/components/ui/looks";

export function LabsHeader() {
  const scrolled = useScrolled();
  return (
    <header data-scrolled={scrolled} className={HEADER_BAR}>
      <div className="gutter mx-auto flex h-full max-w-7xl items-center gap-8">
        <HomeLink />
        <div className="ml-auto flex items-center gap-2">
          <AccountMenu onPhone />
        </div>
      </div>
    </header>
  );
}

const FOOTER_LINK = "text-sm text-muted-foreground transition-colors hover:text-foreground";

export function LabsFooter() {
  return (
    <footer className="border-t bg-void">
      <div className="gutter mx-auto flex max-w-7xl flex-col gap-4 py-10 sm:flex-row sm:items-center sm:justify-between">
        {/* What Arcosmos is, in the site's own words (SITE_SUMMARY). */}
        <p className="text-sm text-muted-foreground">
          The labs are built on{" "}
          <Link to="/" className={LINK}>
            Arcosmos
          </Link>
          , one API for astronomical data, and run by Arcvos LLC.
        </p>
        <nav aria-label="Labs" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link to="/accessibility" className={FOOTER_LINK}>
            Accessibility
          </Link>
          {/* Google's sign-in review needs the home page to link the policy. */}
          <Link to="/privacy" className={FOOTER_LINK}>
            Privacy policy
          </Link>
          <Link to="/terms" className={FOOTER_LINK}>
            Terms of service
          </Link>
          <Link to="/contact" className={FOOTER_LINK}>
            Contact
          </Link>
        </nav>
      </div>
    </footer>
  );
}
