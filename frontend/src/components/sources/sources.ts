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
    description:
      "Every DR3 and DR4 source hosted: positions, parallaxes and photometry for 2 billion.",
    badge: "DR4",
  },
  {
    title: "SIMBAD",
    to: "/sources/simbad",
    description: "Identifiers, object types and references for named objects.",
  },
  {
    title: "VizieR",
    to: "/sources/vizier",
    description: "Published catalogs hosted in full: nearby stars, Hipparcos and star diameters.",
  },
  {
    title: "NASA Exoplanet Archive",
    to: "/sources/nasa-exoplanet-archive",
    description: "Confirmed planets and their measured parameters.",
  },
  {
    title: "Literature compilation",
    to: "/sources/literature",
    description: "Values copied from papers for famous stars the catalogs miss.",
  },
];
