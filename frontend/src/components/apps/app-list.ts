import type { LinkProps } from "@tanstack/react-router";
import { SIZES_HOME } from "./sizes/examples";
import {
  ChartScatterIcon,
  EarthIcon,
  ListChecksIcon,
  OrbitIcon,
  ScalingIcon,
  SearchIcon,
  SparklesIcon,
  SunIcon,
  WaypointsIcon,
  type LucideIcon,
} from "lucide-react";

/** A link to a page of the site: its route, and the params a route with them needs. */
export interface AppLink {
  to: LinkProps["to"];
  params?: LinkProps["params"];
}

export interface AppEntry {
  /** The app's name, as every link to it reads. */
  title: string;
  /** The app's route, which names it everywhere: its head, share image and structured data. */
  to: LinkProps["to"];
  /**
   * The page the app opens on, where its route moves (301) without a query, for an app with
   * no page of its own. Every link to the app leads there (appLink), and the sitemap and the
   * app's structured data name it (appPath).
   */
  opensAt?: AppLink;
  /** One line, for the header's menu. */
  description: string;
  /** A few sentences in the words people search with, for the apps page and the home page. */
  summary: string;
  icon: LucideIcon;
  badge?: string;
}

/**
 * The apps, each an ordinary client of the public API, in the order every list of them
 * shows: the header's menu, the footer, the apps page, the home page and the sitemap. The first
 * three are the user's choice (2026-12-19).
 */
export const APPS: AppEntry[] = [
  {
    title: "Milky Way map",
    to: "/apps/milky-way",
    description: "Our galaxy in 3D, nearly a billion stars to fly through.",
    summary:
      "A 3D map of our galaxy: fly from the stars around the Sun out across the Milky Way, and pick any star to see what it is. Nearly a billion stars from ESA's Gaia mission, with the brightest placed from Hipparcos and published papers.",
    icon: SparklesIcon,
    badge: "Preview",
  },
  {
    title: "Star size comparison",
    to: "/apps/sizes",
    opensAt: SIZES_HOME,
    description: "Any two stars or planets side by side at their true relative size.",
    summary:
      "Put any two stars or planets side by side at their true relative size: the Sun beside Betelgeuse, Earth beside Jupiter, a red dwarf beside a hypergiant. Every radius is traced to the measurement it comes from.",
    icon: ScalingIcon,
  },
  {
    title: "Object lookup",
    to: "/apps/lookup",
    description: "Resolve any name or designation and compare what every catalog says.",
    summary:
      "Look up any star, exoplanet or galaxy by name or catalog number (HD, HIP, Gaia DR3) and see what SIMBAD, Gaia, the NASA Exoplanet Archive and the nearby-star catalogs each say about it, every value with its source.",
    icon: SearchIcon,
  },
  {
    title: "Stellar neighborhood",
    to: "/apps/neighborhood",
    description: "The stars around any nearby star, mapped in 3D.",
    summary:
      "A 3D map of the nearest stars to the Sun, out to about 400 light-years. Fly to any nearby star, see its neighbors within 10, 20 or 100 light-years, and find the ones with planets.",
    icon: OrbitIcon,
  },
  {
    title: "H–R diagram",
    to: "/apps/hr",
    description: "Every nearby star by color and luminosity, to filter, select and explore.",
    summary:
      "An interactive Hertzsprung–Russell (HR) diagram of more than 320,000 real stars within about 100 parsecs, by Gaia color and brightness. Find the main sequence, giants and white dwarfs, and select any group to see where it lies in space.",
    icon: ChartScatterIcon,
  },
  {
    title: "Constellations",
    to: "/apps/constellations",
    description: "Twenty constellations to page through, every star a click away.",
    summary:
      "Twenty of the best-known constellations, from Orion to Ursa Major and the Southern Cross, each star named and a click away from its distance, type and size.",
    icon: WaypointsIcon,
  },
  {
    title: "System viewer",
    to: "/apps/system",
    description: "A star's planets and companions, with every paper's parameters side by side.",
    summary:
      "See an exoplanet system's planets on their orbits, from TRAPPIST-1's seven to Kepler-90's eight, with every parameter set the NASA Exoplanet Archive lists side by side.",
    icon: SunIcon,
  },
  {
    title: "Habitable zone chart",
    to: "/apps/habitable-zone",
    description: "Every known exoplanet by its starlight and its star, against the habitable zone.",
    summary:
      "Every exoplanet with a known starlight, plotted against its star's temperature over the habitable zone, the band where an Earth-like planet could keep liquid water. Find the rocky planets in the zone, filter by size, discovery method and distance, and select any group to count and download.",
    icon: EarthIcon,
  },
  {
    title: "Batch name resolver",
    to: "/apps/resolve",
    description: "Paste a list of names and get canonical objects and positions back.",
    summary:
      "Paste a list of up to 500 star, exoplanet and galaxy names or catalog designations, and get each one's coordinates (RA and Dec), canonical name and id back, ready to export as CSV.",
    icon: ListChecksIcon,
  },
];

/** Where a link to an app leads: the page it opens on, else its route. */
export function appLink(app: AppEntry): AppLink {
  return app.opensAt ?? { to: app.to };
}

/** The path of the page an app opens on, its params filled in: /compare/sun-vs-betelgeuse. */
export function appPath(app: AppEntry): string {
  const { to, params } = appLink(app);
  // An app's params are plain values, never the router's function of the current ones.
  const values = typeof params === "object" ? (params as Record<string, string>) : {};
  return String(to).replace(/\$(\w+)/g, (_, name: string) =>
    encodeURIComponent(values[name] ?? ""),
  );
}
