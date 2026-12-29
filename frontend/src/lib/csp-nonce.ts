// The nonce of the page being rendered: the word its inline scripts carry, so that the page's
// Content-Security-Policy runs them and no others (server/security-headers.ts, which makes it).
//
// The router is built in the browser too, so this module reads the store the server keeps on
// the global object instead of importing it. In the browser there is none: TanStack reads the
// nonce there from the page's own csp-nonce meta tag.

/** Where the server keeps the nonce of the request it is answering, on the global object. */
export const NONCES = Symbol.for("arcosmos.security.nonces");

export interface NonceStore {
  getStore(): string | undefined;
  run<T>(nonce: string, fn: () => T): T;
}

export function renderNonce(): string | undefined {
  return (globalThis as { [NONCES]?: NonceStore })[NONCES]?.getStore();
}
