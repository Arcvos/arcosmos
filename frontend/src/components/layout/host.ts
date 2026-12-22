import { useRouter } from "@tanstack/react-router";
import { isLabsHost } from "#/lib/hosts";

/**
 * Whether the page is on the labs' host (lib/hosts.ts). The router's origin is the request's
 * on the server and the window's in the browser, so both renders agree.
 */
export function useOnLabsHost(): boolean {
  const { origin } = useRouter();
  return isLabsHost(new URL(origin).hostname);
}
