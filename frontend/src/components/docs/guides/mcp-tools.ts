// The MCP server's tools, as the MCP guide lists them. mcp-tools.test.ts holds the list to the
// server's own (api/src/mcp/tools.ts): every tool once, in the order the server lists them.

/** The server's address. */
export const MCP_URL = "https://api.arcosmos.space/mcp";

export interface McpTool {
  /** Its name, as a client shows it. */
  name: string;
  /** What it answers, in a line. */
  answers: string;
  /** The routes it calls, as the API reference names them. */
  routes: string[];
}

export const MCP_TOOLS = [
  {
    name: "resolve_names",
    answers:
      "Which objects up to 100 names, designations or ids are, with candidates and suggestions.",
    routes: ["POST /objects/resolve"],
  },
  {
    name: "get_object",
    answers:
      "One object: its type, position, identifiers, derived values and each catalog's values, with their sources.",
    routes: ["GET /objects/{identifier}"],
  },
  {
    name: "get_system",
    answers: "A star's system: its stars and their planets, with orbits, sizes and masses.",
    routes: ["GET /objects/{identifier}/system"],
  },
  {
    name: "search_exoplanets",
    answers:
      "Confirmed planets by distance, radius, mass, period, temperature, insolation and discovery.",
    routes: ["GET /exoplanets"],
  },
  {
    name: "search_stars",
    answers:
      "Stars within about 100 pc by distance, magnitude, absolute magnitude, color and planets.",
    routes: ["GET /stars"],
  },
  {
    name: "stars_near",
    answers: "The stars within a distance in space of an object or a point, nearest first.",
    routes: ["GET /objects/{identifier}/nearby", "GET /sky/nearby"],
  },
  {
    name: "distance_between",
    answers: "The distance between two nearby stars, with its uncertainty.",
    routes: ["GET /objects/{identifier}/distance/{other}"],
  },
  {
    name: "cone_search",
    answers: "Every object within an angle on the sky of a position or an object.",
    routes: ["GET /sky/cone", "GET /objects/{identifier}/cone"],
  },
  {
    name: "cross_match",
    answers:
      "The objects at up to 100 positions, each star moved to the position's epoch by its motion.",
    routes: ["POST /sky/match"],
  },
  {
    name: "get_catalog_record",
    answers: "One catalog row as published, any Gaia DR3 or DR4 source among them.",
    routes: ["GET /catalogs/{id}/records/{key}"],
  },
] as const satisfies McpTool[];
