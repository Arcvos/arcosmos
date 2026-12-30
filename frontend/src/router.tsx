import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { renderNonce } from './lib/csp-nonce'
import { HOST_REWRITE } from './lib/hosts'
import { parseSearch, stringifySearch } from './lib/search-params'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    parseSearch,
    stringifySearch,
    scrollRestoration: true,
    // A lab step's words start at their top. Without this the router carries the last step's
    // scroll over to the next one, whose card is the same element.
    scrollToTopSelectors: ['[data-step-words]'],
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    // The labs are on a host of their own, labs.arcosmos.space, from the same routes
    // (lib/hosts.ts): an address there is read as its route, and a link to a route is
    // written on the host it belongs to.
    rewrite: HOST_REWRITE,
    // On the server, the router puts the response's nonce on every inline script it writes
    // (server/security-headers.ts).
    ssr: { nonce: renderNonce() },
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
     * one that takes the whole window, as a lab does (routes/_lab.tsx), or has a header of its
     * own, as the professors' dashboard does (routes/_classroom.tsx).
     */
    siteChrome?: false
  }
}
