import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { HOST_REWRITE } from './lib/hosts'
import { parseSearch, stringifySearch } from './lib/search-params'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    parseSearch,
    stringifySearch,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    // The labs are on a host of their own, labs.arcosmos.space, from the same routes
    // (lib/hosts.ts): an address there is read as its route, and a link to a route is
    // written on the host it belongs to.
    rewrite: HOST_REWRITE,
  })

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
  interface StaticDataRouteOption {
    /**
     * A page that goes without the site header and footer, which the root draws: `false` for
     * one that takes the whole window or has a header of its own, as the professors' dashboard
     * does (routes/_classroom.tsx); `"outside-labs"` for the labs' layout (routes/_lab.tsx),
     * which goes without them only under a page that gives its frame a `labShell`.
     */
    siteChrome?: false | 'outside-labs'
  }
}
