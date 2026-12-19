import { useEffect, useState } from "react";
import { Link, type LinkProps } from "@tanstack/react-router";
import { ArrowRightIcon, DatabaseIcon, MenuIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { APPS as APP_LIST, appLink } from "#/components/apps/app-list";
import { GitHubMark } from "#/components/brand/GitHubMark";
import { Wordmark } from "#/components/brand/Wordmark";
import { AccountMenu, MobileAccountButton } from "#/components/layout/AccountMenu";
import { DATA_SOURCES } from "#/components/sources/sources";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "#/components/ui/accordion";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
} from "#/components/ui/navigation-menu";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "#/components/ui/sheet";
import { SOURCE_REPO } from "#/lib/site";
import { IconTile } from "#/components/ui/card";
import { FINE_PRINT } from "#/components/ui/facts";
import { MENU_ROW } from "#/components/ui/looks";

/** A page that exists goes through the router (`to`); a placeholder is a plain `href`. */
type Destination = { to: LinkProps["to"]; params?: LinkProps["params"] } | { href: string };

type NavEntry = {
  title: string;
  description: string;
  icon?: LucideIcon;
  badge?: string;
} & Destination;

// No Product menu until its pages exist: of its entries (object resolution, spatial queries,
// cross-matching, exoplanets, the Research Platform), only the API reference had a page.

const SOURCES: NavEntry[] = DATA_SOURCES;

// Demo apps built on the public API (components/apps/app-list.ts).
const APPS: NavEntry[] = APP_LIST.map((app) => ({
  title: app.title,
  ...appLink(app),
  description: app.description,
  icon: app.icon,
  badge: app.badge,
}));

type HeaderLink = { title: string } & Destination;

const LINKS: HeaderLink[] = [
  // Classroom (/labs) is linked only under `vp dev`, for building labs: Vite replaces
  // `import.meta.env.DEV` with false in `vp build`, so the link isn't in a deployed site.
  ...(import.meta.env.DEV ? [{ title: "Classroom", to: "/labs" } as const] : []),
  { title: "Docs", to: "/docs/api" },
  { title: "Pricing", to: "/pricing" },
  { title: "About", to: "/about" },
  { title: "Contact", to: "/contact" },
];

export function SiteHeader() {
  const scrolled = useScrolled();

  return (
    <header
      data-scrolled={scrolled}
      className="fixed inset-x-0 top-0 z-50 h-(--header-height) border-b border-transparent transition-[background-color,border-color,backdrop-filter] duration-300 data-[scrolled=true]:border-border data-[scrolled=true]:bg-glass/88 data-[scrolled=true]:backdrop-blur-lg"
    >
      <div className="gutter mx-auto flex h-full max-w-7xl items-center gap-8">
        <Logo />

        <NavigationMenu className="hidden lg:flex">
          <NavigationMenuList className="gap-1">
            <NavigationMenuItem>
              <NavigationMenuTrigger>Apps</NavigationMenuTrigger>
              <NavigationMenuContent>
                <div className="w-140">
                  <ul className="grid grid-cols-2 gap-1">
                    {APPS.map((entry) => (
                      <li key={entry.title}>
                        <MenuEntry entry={entry} />
                      </li>
                    ))}
                  </ul>
                  <div aria-hidden="true" className="my-1.5 h-px bg-border" />
                  <NavigationMenuLink asChild>
                    <Link to="/docs/api" className="justify-between px-3 text-muted-foreground">
                      <span>
                        <span className="text-foreground">Built on the public API.</span> Every app
                        shows the calls it makes.
                      </span>
                      <ArrowRightIcon />
                    </Link>
                  </NavigationMenuLink>
                </div>
              </NavigationMenuContent>
            </NavigationMenuItem>

            <NavigationMenuItem>
              <NavigationMenuTrigger>Data sources</NavigationMenuTrigger>
              <NavigationMenuContent>
                <div className="w-140">
                  <ul className="grid grid-cols-2 gap-1">
                    {SOURCES.map((entry) => (
                      <li key={entry.title}>
                        <MenuEntry entry={{ ...entry, icon: DatabaseIcon }} />
                      </li>
                    ))}
                  </ul>
                  <div aria-hidden="true" className="my-1.5 h-px bg-border" />
                  <NavigationMenuLink asChild>
                    <Link
                      to="/sources/gaia"
                      hash="dr4"
                      className="justify-between px-3 text-muted-foreground"
                    >
                      <span>
                        <span className="text-foreground">Gaia DR4</span> is here, beside DR3. Every
                        release keeps its own name.
                      </span>
                      <ArrowRightIcon />
                    </Link>
                  </NavigationMenuLink>
                </div>
              </NavigationMenuContent>
            </NavigationMenuItem>

            {LINKS.map((link) => (
              <NavigationMenuItem key={link.title}>
                <NavigationMenuLink asChild className={navigationMenuTriggerStyle()}>
                  <HeaderAnchor link={link} />
                </NavigationMenuLink>
              </NavigationMenuItem>
            ))}
          </NavigationMenuList>
        </NavigationMenu>

        <div className="ml-auto flex items-center gap-2">
          <Button asChild variant="quiet" size="icon">
            <a href={SOURCE_REPO} aria-label="Arcosmos on GitHub" title="Arcosmos on GitHub">
              <GitHubMark className="size-5" />
            </a>
          </Button>
          <AccountMenu />
          {/* On phones both actions live in the menu, which leaves the header room for it. */}
          <Button variant="main" asChild className="hidden sm:inline-flex">
            <Link to="/api-keys">
              Get API key
              <ArrowRightIcon />
            </Link>
          </Button>
          <MobileNav />
        </div>
      </div>
    </header>
  );
}

/** The wordmark from the hero, at nav size. The starfield fill is skipped this small. */
function Logo() {
  return (
    <Link to="/" aria-label="Arcosmos home" className="shrink-0 rounded-sm py-2">
      <Wordmark />
    </Link>
  );
}

function MenuEntry({ entry }: { entry: NavEntry }) {
  const Icon = entry.icon;
  return (
    <NavigationMenuLink asChild>
      <NavAnchor dest={entry} className="items-start gap-3 p-2.5">
        {Icon && (
          <IconTile className="mt-0.5 size-9 [&_svg]:size-4.5">
            <Icon />
          </IconTile>
        )}
        <span className="flex flex-col gap-0.5">
          <span className="flex items-center gap-2 font-semibold text-foreground">
            {entry.title}
            {entry.badge && <Badge variant="main">{entry.badge}</Badge>}
          </span>
          <span className={FINE_PRINT}>{entry.description}</span>
        </span>
      </NavAnchor>
    </NavigationMenuLink>
  );
}

/**
 * An anchor to a destination: a router link for a page that exists, a plain href for a
 * placeholder. Props from an `asChild` parent (class names, handlers, the ref) pass through
 * to the element.
 */
function NavAnchor({
  dest,
  ...props
}: { dest: Destination } & Omit<React.ComponentProps<"a">, "href">) {
  return "to" in dest ? (
    <Link to={dest.to} params={dest.params} {...props} />
  ) : (
    <a href={dest.href} {...props} />
  );
}

/** One of LINKS as an anchor, titled. */
function HeaderAnchor({
  link,
  ...props
}: { link: HeaderLink } & Omit<React.ComponentProps<"a">, "href" | "children">) {
  return (
    <NavAnchor dest={link} {...props}>
      {link.title}
    </NavAnchor>
  );
}

function MobileNav() {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="quiet" size="icon" className="lg:hidden" aria-label="Open menu">
          <MenuIcon className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-sm">
        <SheetHeader className="h-(--header-height) justify-center">
          <SheetTitle className="sr-only">Arcosmos</SheetTitle>
          <Wordmark />
          <SheetDescription className="sr-only">Site navigation</SheetDescription>
        </SheetHeader>

        <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-5 py-2">
          <Accordion type="multiple" defaultValue={["apps"]}>
            <MobileGroup value="apps" title="Apps" entries={APPS} />
            <MobileGroup value="sources" title="Data sources" entries={SOURCES} />
          </Accordion>
          <ul className="flex flex-col border-t py-2">
            {LINKS.map((link) => (
              <li key={link.title}>
                <SheetClose asChild>
                  <HeaderAnchor
                    link={link}
                    className="flex h-11 items-center text-md font-semibold transition-colors hover:text-nebula-soft"
                  />
                </SheetClose>
              </li>
            ))}
          </ul>
        </nav>

        <SheetFooter>
          <SheetClose asChild>
            <Button variant="main" asChild size="lg">
              <Link to="/api-keys">
                Get API key
                <ArrowRightIcon />
              </Link>
            </Button>
          </SheetClose>
          <MobileAccountButton />
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function MobileGroup({
  value,
  title,
  entries,
}: {
  value: string;
  title: string;
  entries: NavEntry[];
}) {
  return (
    <AccordionItem value={value}>
      <AccordionTrigger className="py-3">{title}</AccordionTrigger>
      <AccordionContent>
        <ul className="flex flex-col gap-1">
          {entries.map((entry) => (
            <li key={entry.title}>
              <SheetClose asChild>
                <NavAnchor dest={entry} className={cn(MENU_ROW, "flex flex-col gap-0.5")}>
                  <span className="flex items-center gap-2 font-semibold text-foreground">
                    {entry.title}
                    {entry.badge && <Badge variant="main">{entry.badge}</Badge>}
                  </span>
                  <span className={FINE_PRINT}>{entry.description}</span>
                </NavAnchor>
              </SheetClose>
            </li>
          ))}
        </ul>
      </AccordionContent>
    </AccordionItem>
  );
}

/** True once the page has scrolled past the top, so the header can pick up a backdrop. */
function useScrolled(threshold = 8) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > threshold);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [threshold]);

  return scrolled;
}
