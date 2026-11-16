import type { LinkProps } from "@tanstack/react-router";

export type DataSource = {
  title: string;
  to: LinkProps["to"];
  description: string;
  badge?: string;
};

/** The data-source pages, in the order the header's Data sources menu lists them. */
export const DATA_SOURCES: DataSource[] = [
  {
    title: "Gaia",
    to: "/sources/gaia",
    description: "Positions, parallaxes and photometry for 1.8 billion sources.",
    badge: "DR3",
  },
  {
    title: "SIMBAD",
    to: "/sources/simbad",
    description: "Identifiers, object types and references for named objects.",
  },
  {
    title: "VizieR",
    to: "/sources/vizier",
    description: "Published catalogs, with the most popular hosted in full.",
  },
  {
    title: "NASA Exoplanet Archive",
    to: "/sources/nasa-exoplanet-archive",
    description: "Confirmed planets and their measured parameters.",
  },
];
