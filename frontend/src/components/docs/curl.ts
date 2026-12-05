/**
 * The curl command for a GET of the public API, with the reader's own key in
 * `$ARCOSMOS_API_KEY`: what the pages that show a request give to copy.
 */
export function curlOf(origin: string, path: string) {
  return `curl -H "Authorization: Bearer $ARCOSMOS_API_KEY" '${origin}/api/v1${path}'`;
}
