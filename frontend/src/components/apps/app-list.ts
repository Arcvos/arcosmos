import type { LinkProps } from "@tanstack/react-router";
import {
  ChartScatterIcon,
  ListChecksIcon,
  OrbitIcon,
  ScalingIcon,
  SearchIcon,
  SparklesIcon,
  SunIcon,
  WaypointsIcon,
  type LucideIcon,
} from "lucide-react";

export interface AppEntry {
  /** The app's name, as every link to it reads. */
  title: string;
  to: LinkProps["to"];
  /** One line, for the header's menu. */
  description: string;
  /** A few sentences in the words people search with, for the apps page and the home page. */
  summary: string;
  icon: LucideIcon;
  badge?: string;
}

/**
 * The apps, each an ordinary client of the public API, in the order every list of them
 * shows: the header's menu, the footer, the apps page, the home page and the sitemap.
 */
export const APPS: AppEntry[] = [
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
    title: "Gaia",
    to: "/apps/gaia",
    description: "The stars Gaia measured, mapped in 3D.",
    summary:
      "A 3D star map built from ESA's Gaia mission: fly from the stars around the Sun out across the Milky Way, and pick any star to see what Gaia measured of it.",
    icon: SparklesIcon,
    badge: "Preview",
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
    title: "Star size comparison",
    to: "/apps/sizes",
    description: "Any two stars or planets side by side at their true relative size.",
    summary:
      "Put any two stars or planets side by side at their true relative size: the Sun beside Betelgeuse, Earth beside Jupiter, a red dwarf beside a hypergiant. Every radius is traced to the measurement it comes from.",
    icon: ScalingIcon,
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
