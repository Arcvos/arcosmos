import {
  createRouter as createTanStackRouter,
  parseSearchWith,
  stringifySearchWith,
} from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'

/**
 * How a search value in the address is read: as JSON, the router's default, except a whole
 * number of 16 digits or more, which stays text. Such a number is an identifier, a Gaia
 * source id (?q=5853498713190525696), and as a JSON number it is rounded past 2^53 and
 * names another source or none.
 */
function parseSearchValue(value: string) {
  return /^\d{16,}$/.test(value) ? value : JSON.parse(value)
}

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    parseSearch: parseSearchWith(parseSearchValue),
    stringifySearch: stringifySearchWith(JSON.stringify, parseSearchValue),
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
  })

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
