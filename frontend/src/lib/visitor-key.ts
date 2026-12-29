/**
 * The key an address is rate limited by: an IPv4 address as it is, an IPv6 address as its
 * /64, since one connection holds a whole /64 of them. The API counts visitors the same way
 * (visitorAddress in api/src/v1/first-party.ts).
 */
export function visitorKey(address: string): string {
  if (!address.includes(":")) return address;
  // As a URL's host, an address is written in its shortest form, whatever form it came in.
  let host: string;
  try {
    host = new URL(`http://[${address}]`).hostname.slice(1, -1);
  } catch {
    return address;
  }
  const [head, tail] = host.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const end = tail ? tail.split(":") : [];
    while (groups.length + end.length < 8) groups.push("0");
    groups.push(...end);
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}
