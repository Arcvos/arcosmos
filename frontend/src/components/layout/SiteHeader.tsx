import { useEffect, useState } from "react";
import { Link, type LinkProps } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  ChartScatterIcon,
  CombineIcon,
  CrosshairIcon,
  DatabaseIcon,
  EarthIcon,
  FlaskConicalIcon,
  ListChecksIcon,
  MenuIcon,
  OrbitIcon,
  ScalingIcon,
  SearchIcon,
  SparklesIcon,
  SunIcon,
  WaypointsIcon,
  type LucideIcon,
} from "lucide-react";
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
import { Separator } from "#/components/ui/separator";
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
import { LAB_IDS } from "#/lib/lab-ids";

/** A page that exists goes through the router (`to`); a placeholder is a plain `href`. */
type Destination = { to: LinkProps["to"] } | { href: string };

type NavEntry = {
  title: string;
  description: string;
  icon?: LucideIcon;
  badge?: string;
} & Destination;

// Placeholder destinations (href "#") until these pages exist.

const PRODUCT: NavEntry[] = [
  {
    title: "Object resolution",
    href: "#",
    description: "Turn any name, alias or catalog ID into one canonical object.",
    icon: CrosshairIcon,
  },
  {
    title: "Spatial queries",
    href: "#",
    description: "Cone searches and true 3D proximity, measured in light-years.",
    icon: OrbitIcon,
  },
  {
    title: "Cross-matching",
    href: "#",
    description: "Match sources across catalogs, with epoch and proper motion handled.",
    icon: CombineIcon,
  },
  {
    title: "Exoplanets",
    href: "#",
    description: "Every confirmed planet, normalized and linked to its host star.",
    icon: EarthIcon,
  },
  {
    title: "Research Platform",
    href: "#",
    description: "Shareable datasets, reproducible workflows and team workspaces.",
    icon: FlaskConicalIcon,
    badge: "Soon",
  },
];

const SOURCES: NavEntry[] = DATA_SOURCES;

// Demo apps built on the public API. Each is a client of /api/v1, like any developer's.
const APPS: NavEntry[] = [
  {
    title: "Object lookup",
    to: "/apps/lookup",
    description: "Resolve any name or designation and compare what every catalog says.",
    icon: SearchIcon,
  },
  {
    title: "Stellar neighborhood",
    to: "/apps/neighborhood",
    description: "The stars around any nearby star, mapped in 3D.",
    icon: OrbitIcon,
  },
  {
    title: "Gaia",
    to: "/apps/gaia",
    description: "The stars Gaia measured, mapped in 3D.",
    icon: SparklesIcon,
    badge: "Preview",
  },
  {
    title: "H–R diagram",
    to: "/apps/hr",
    description: "Every nearby star by color and luminosity, to filter, select and explore.",
    icon: ChartScatterIcon,
  },
  {
    title: "Constellations",
    to: "/apps/constellations",
    description: "Twenty constellations to page through, every star a click away.",
    icon: WaypointsIcon,
  },
  {
    title: "System viewer",
    to: "/apps/system",
    description: "A star's planets and companions, with every paper's parameters side by side.",
    icon: SunIcon,
  },
  {
    title: "Size comparison",
    to: "/apps/sizes",
    description: "Any two stars side by side at their true relative size.",
    icon: ScalingIcon,
  },
  {
    title: "Exoplanet explorer",
    href: "#",
    description: "Filter and plot confirmed planets by size, orbit and temperature.",
    icon: EarthIcon,
    badge: "Soon",
  },
  {
    title: "Batch resolver",
    to: "/apps/resolve",
    description: "Paste a list of names and get canonical objects and positions back.",
    icon: ListChecksIcon,
  },
];

type HeaderLink = { title: string } & Destination;

const LINKS: HeaderLink[] = [
  // A clone of the public repo has no labs (lib/labs.ts), so no Classroom to link to.
  ...(LAB_IDS.length > 0 ? [{ title: "Classroom", to: "/labs" } as const] : []),
  { title: "Docs", to: "/docs/api" },
  { title: "Pricing", to: "/pricing" },
  { title: "Changelog", href: "#" },
];

export function SiteHeader() {
  const scrolled = useScrolled();

  return (
    <header
      data-scrolled={scrolled}
      className="fixed inset-x-0 top-0 z-50 h-(--header-height) border-b border-transparent transition-[background-color,border-color,backdrop-filter] duration-300 after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-linear-to-r after:from-transparent after:via-nebula/60 after:to-transparent after:opacity-0 after:transition-opacity after:duration-300 data-[scrolled=true]:border-border/60 data-[scrolled=true]:bg-background/70 data-[scrolled=true]:backdrop-blur-xl data-[scrolled=true]:after:opacity-100"
    >
      <div className="gutter mx-auto flex h-full max-w-7xl items-center gap-8">
        <Logo />

        <NavigationMenu className="hidden lg:flex">
          <NavigationMenuList className="gap-1">
            <NavigationMenuItem>
              <NavigationMenuTrigger className="bg-transparent text-foreground/80 hover:text-foreground data-open:text-foreground">
                Product
              </NavigationMenuTrigger>
              <NavigationMenuContent>
                <ul className="grid w-160 grid-cols-[15rem_1fr] gap-1">
                  <li className="row-span-5">
                    <FeaturedCard />
                  </li>
                  {PRODUCT.map((entry) => (
                    <li key={entry.title}>
                      <MenuEntry entry={entry} />
                    </li>
                  ))}
                </ul>
              </NavigationMenuContent>
            </NavigationMenuItem>

            <NavigationMenuItem>
              <NavigationMenuTrigger className="bg-transparent text-foreground/80 hover:text-foreground data-open:text-foreground">
                Data sources
              </NavigationMenuTrigger>
              <NavigationMenuContent>
                <div className="w-140">
                  <ul className="grid grid-cols-2 gap-1">
                    {SOURCES.map((entry) => (
                      <li key={entry.title}>
                        <MenuEntry entry={{ ...entry, icon: DatabaseIcon }} />
                      </li>
                    ))}
                  </ul>
                  <Separator className="my-1" />
                  <NavigationMenuLink asChild>
                    <Link
                      to="/sources/gaia"
                      hash="dr4"
                      className="justify-between px-3 text-muted-foreground"
                    >
                      <span>
                        <span className="text-foreground">Gaia DR4</span> arrives December 2026.
                        Every release gets its own namespace.
                      </span>
                      <ArrowRightIcon />
                    </Link>
                  </NavigationMenuLink>
                </div>
              </NavigationMenuContent>
            </NavigationMenuItem>

            <NavigationMenuItem>
              <NavigationMenuTrigger className="bg-transparent text-foreground/80 hover:text-foreground data-open:text-foreground">
                Apps
              </NavigationMenuTrigger>
              <NavigationMenuContent>
                <div className="w-140">
                  <ul className="grid grid-cols-2 gap-1">
                    {APPS.map((entry) => (
                      <li key={entry.title}>
                        <MenuEntry entry={entry} />
                      </li>
                    ))}
                  </ul>
                  <Separator className="my-1" />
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

            {LINKS.map((link) => (
              <NavigationMenuItem key={link.title}>
                <NavigationMenuLink
                  asChild
                  className={`${navigationMenuTriggerStyle()} bg-transparent text-foreground/80 hover:text-foreground aria-[current=page]:text-foreground`}
                >
                  <HeaderAnchor link={link} />
                </NavigationMenuLink>
              </NavigationMenuItem>
            ))}
          </NavigationMenuList>
        </NavigationMenu>

        <div className="ml-auto flex items-center gap-2">
          <AccountMenu />
          {/* On phones both actions live in the menu, which leaves the header room for it. */}
          <Button asChild size="lg" className="hidden px-3.5 sm:inline-flex">
            <Link to="/api-keys">
              Get API key
              <ArrowRightIcon data-icon="inline-end" />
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
      <Wordmark className="text-[0.95rem]" />
    </Link>
  );
}

function FeaturedCard() {
  return (
    <NavigationMenuLink asChild>
      <Link
        to="/docs/api"
        className="relative isolate h-full flex-col items-start justify-end gap-2 overflow-hidden bg-secondary p-4 hover:bg-secondary focus:bg-secondary"
      >
        <span
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[radial-gradient(120%_70%_at_0%_100%,color-mix(in_oklab,var(--color-nebula)_60%,transparent),transparent_65%),radial-gradient(70%_50%_at_100%_0%,rgb(255_255_255/0.12),transparent_70%)]"
        />
        <span
          aria-hidden="true"
          className="absolute inset-0 -z-10 opacity-70 bg-[radial-gradient(circle_at_18%_22%,#fff_0.6px,transparent_1.2px),radial-gradient(circle_at_72%_14%,#fff_0.5px,transparent_1px),radial-gradient(circle_at_86%_48%,#d6c4ff_0.7px,transparent_1.4px),radial-gradient(circle_at_40%_40%,#fff_0.4px,transparent_1px),radial-gradient(circle_at_60%_70%,#fff_0.5px,transparent_1px)]"
        />
        <Badge variant="outline" className="border-nebula/50 bg-background/40 text-foreground">
          API v1
        </Badge>
        <span className="font-brand text-sm tracking-[0.18em] text-foreground">ARCOSMOS API</span>
        <span className="text-[13px] leading-snug text-foreground/75">
          Gaia, SIMBAD, VizieR and the NASA Exoplanet Archive behind one query.
        </span>
      </Link>
    </NavigationMenuLink>
  );
}

function MenuEntry({ entry }: { entry: NavEntry }) {
  const Icon = entry.icon;
  return (
    <NavigationMenuLink asChild>
      <NavAnchor dest={entry} className="items-start gap-3 p-2.5">
        {Icon && (
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-secondary/60 text-nebula-soft">
            <Icon />
          </span>
        )}
        <span className="flex flex-col gap-0.5">
          <span className="flex items-center gap-2 font-medium text-foreground">
            {entry.title}
            {entry.badge && (
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px] text-nebula-soft">
                {entry.badge}
              </Badge>
            )}
          </span>
          <span className="text-[13px] leading-snug text-muted-foreground">
            {entry.description}
          </span>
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
  return "to" in dest ? <Link to={dest.to} {...props} /> : <a href={dest.href} {...props} />;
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
        <Button variant="ghost" size="icon-lg" className="lg:hidden" aria-label="Open menu">
          <MenuIcon className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full gap-0 border-border/60 sm:max-w-sm">
        <SheetHeader className="h-(--header-height) justify-center border-b border-border/60 px-5">
          <SheetTitle className="sr-only">Arcosmos</SheetTitle>
          <Wordmark className="text-[0.95rem]" />
          <SheetDescription className="sr-only">Site navigation</SheetDescription>
        </SheetHeader>

        <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-5 py-2">
          <Accordion type="multiple" defaultValue={["product"]}>
            <MobileGroup value="product" title="Product" entries={PRODUCT} />
            <MobileGroup value="sources" title="Data sources" entries={SOURCES} />
            <MobileGroup value="apps" title="Apps" entries={APPS} />
          </Accordion>
          <ul className="flex flex-col border-t border-border/60 py-2">
            {LINKS.map((link) => (
              <li key={link.title}>
                <SheetClose asChild>
                  <HeaderAnchor
                    link={link}
                    className="flex h-11 items-center text-base font-medium text-foreground/90 hover:text-foreground"
                  />
                </SheetClose>
              </li>
            ))}
          </ul>
        </nav>

        <SheetFooter className="border-t border-border/60 px-5 py-4">
          <SheetClose asChild>
            <Button asChild size="lg" className="h-11">
              <Link to="/api-keys">
                Get API key
                <ArrowRightIcon data-icon="inline-end" />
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
    <AccordionItem value={value} className="border-border/60">
      <AccordionTrigger className="py-3 text-base hover:no-underline">{title}</AccordionTrigger>
      <AccordionContent className="[&_a]:no-underline">
        <ul className="flex flex-col gap-1">
          {entries.map((entry) => (
            <li key={entry.title}>
              <SheetClose asChild>
                <NavAnchor
                  dest={entry}
                  className="flex flex-col gap-0.5 rounded-md px-3 py-2 hover:bg-muted"
                >
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    {entry.title}
                    {entry.badge && (
                      <Badge
                        variant="secondary"
                        className="h-4 px-1.5 text-[10px] text-nebula-soft"
                      >
                        {entry.badge}
                      </Badge>
                    )}
                  </span>
                  <span className="text-[13px] leading-snug text-muted-foreground">
                    {entry.description}
                  </span>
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
