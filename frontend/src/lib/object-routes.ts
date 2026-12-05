// The router's side of object pages (lib/object-paths.ts): links and redirects to
// /stars/$slug, /planets/$slug and /objects/$slug, each typed against its own route.

import { redirect } from "@tanstack/react-router";
import type { ObjectPath } from "./object-paths";

/** The `to` and `params` of a Link to an object's page. */
export function objectLink({ section, key }: ObjectPath) {
  const params = { slug: key };
  switch (section) {
    case "stars":
      return { to: "/stars/$slug", params } as const;
    case "planets":
      return { to: "/planets/$slug", params } as const;
    case "objects":
      return { to: "/objects/$slug", params } as const;
  }
}

/**
 * A permanent redirect to an object's page, for a loader to throw: the page an address that
 * isn't the object's own (/apps/lookup?q=alf Ori, /stars/alpha-orionis) now lives at.
 */
export function objectRedirect(path: ObjectPath) {
  return redirect({ ...objectLink(path), statusCode: 301 });
}
