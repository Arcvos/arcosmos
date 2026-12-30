// The site answers on two hosts (decided by the user on 2026-12-22): arcosmos.space, the API's
// own site (the apps, the docs, keys), and labs.arcosmos.space, the labs, which are sold to
// instructors and are kept apart from it. One Worker and one route tree serve both.
//
// The labs' pages keep their routes (/labs/…, /classroom/…, /a/…), and the router rewrites
// addresses as it reads and writes them (router.tsx): on the labs' host the address /hr is
// the route /labs/hr, and a link from there to a route of the site's goes to arcosmos.space.
// The Worker's entry (src/server.ts) moves a labs' route asked for on the site to the labs'
// host. Sign-in is each host's own (api/src/auth.ts), so is its cookie.
//
// A host is the labs' by its first label alone, so the same rules hold locally
// (labs.localhost:3000 beside localhost:3000) and in production.

/** The labs' host in production. Their canonical addresses are on it (siteUrl in site.ts). */
export const LABS_ORIGIN = "https://labs.arcosmos.space";

const LABS_LABEL = "labs.";

/** Whether a hostname is the labs' (`labs.arcosmos.space`, `labs.localhost`). */
export function isLabsHost(hostname: string): boolean {
  return hostname.startsWith(LABS_LABEL);
}

/** The labs' origin beside an origin of either host. */
export function labsOriginOf(origin: string): string {
  const url = new URL(origin);
  if (!isLabsHost(url.hostname)) url.hostname = `${LABS_LABEL}${url.hostname}`;
  return url.origin;
}

/** The site's origin beside an origin of either host. */
export function siteOriginOf(origin: string): string {
  const url = new URL(origin);
  if (isLabsHost(url.hostname)) url.hostname = url.hostname.slice(LABS_LABEL.length);
  return url.origin;
}

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** The routes the labs' host serves: the labs, the professors' dashboard, the students' links. */
const LABS_ROUTES = ["/labs", "/classroom", "/a"];

/**
 * The first parts of a labs' host's address that aren't a lab: the routes above, and what
 * both hosts serve (`shared`), and the pilot's page (/labs/pilot). No lab may take one as its id (lib/labs.test.ts).
 */
export const RESERVED_ON_LABS = ["labs", "classroom", "a", "sign-in", "auth", "pilot"];

/** Whether a route is one of the labs' host's. */
export function isLabsRoute(path: string): boolean {
  return LABS_ROUTES.some((prefix) => under(path, prefix));
}

/**
 * What both hosts serve, each for its own pages: signing in, Better Auth's routes behind it
 * (each host's own cookie), and the data the instruments fetch as Arrow streams
 * (`/apps/hr/stars.arrow`), which must come from the page's own host.
 */
function shared(path: string): boolean {
  return path === "/sign-in" || under(path, "/auth") || path.endsWith(".arrow");
}

/**
 * On the labs' host, the route an address names: `/` is /labs, `/hr` is /labs/hr, and the
 * dashboard's, a student link's and the shared routes are their own. A route's own path is
 * also read as itself (`/labs/hr`), though the Worker moves those to the short address.
 */
export function labsRouteOf(path: string): string {
  if (isLabsRoute(path) || shared(path)) return path;
  return path === "/" ? "/labs" : `/labs${path}`;
}

/**
 * On the labs' host, a route's address there (`/labs/hr` is `/hr`), or null for a route
 * of the site's, which is on the site's host.
 */
export function labsAddressOf(path: string): string | null {
  if (under(path, "/labs")) return path.slice("/labs".length) || "/";
  if (isLabsRoute(path) || shared(path)) return path;
  return null;
}

/**
 * Where a request for a page belongs, if not where it was asked: a labs' route asked for on
 * the site goes to the labs' host, and a route's own path on the labs' host (`/labs/hr`, as
 * an old link or a sign-in's return has it) to its short address. Null to answer it here.
 * Paths starting with `/_` are the framework's own (server functions), never moved.
 */
export function movedTo(url: URL): string | null {
  const path = url.pathname;
  if (path.startsWith("/_")) return null;
  const rest = `${url.search}${url.hash}`;
  if (isLabsHost(url.hostname)) {
    if (!under(path, "/labs")) return null;
    return `${url.origin}${labsAddressOf(path)}${rest}`;
  }
  if (!isLabsRoute(path)) return null;
  return `${labsOriginOf(url.origin)}${labsAddressOf(path)}${rest}`;
}

/**
 * The router's rewrite (router.tsx). Reading an address on the labs' host gives its route
 * (labsRouteOf). Writing one gives each route's address on its own host: a labs' route on
 * the labs' host, by its short address; any other on the site's. A link across hosts is
 * then a full address, and following it loads the page anew.
 */
export const HOST_REWRITE = {
  input({ url }: { url: URL }): URL | undefined {
    if (!isLabsHost(url.hostname)) return undefined;
    url.pathname = labsRouteOf(url.pathname);
    return url;
  },
  output({ url }: { url: URL }): URL | undefined {
    const rest = `${url.search}${url.hash}`;
    if (isLabsHost(url.hostname)) {
      const address = labsAddressOf(url.pathname);
      if (address !== null) {
        url.pathname = address;
        return url;
      }
      return new URL(`${url.pathname}${rest}`, siteOriginOf(url.origin));
    }
    if (!isLabsRoute(url.pathname)) return undefined;
    return new URL(`${labsAddressOf(url.pathname)}${rest}`, labsOriginOf(url.origin));
  },
};
