import { describe, expect, it } from "vite-plus/test";
import {
  authorizeAgain,
  clientHost,
  connectRequestOf,
  returnsTo,
  withRequest,
} from "./oauth-request";
import { parseSearch, stringifySearch } from "./search-params";

/** A request as the API's OAuth provider signs it: the app's parameters, then its own. */
function signedQuery(extra: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
    redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    scope: "data:read offline_access",
    state: "1e5",
    code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    code_challenge_method: "S256",
    resource: "https://api.arcosmos.space/mcp",
    ...extra,
    exp: "1781234567",
    ba_iat: "1781233967890",
  });
  for (const name of [...new Set([...params.keys(), "ba_param"])].sort()) {
    params.append("ba_param", name);
  }
  params.set("sig", "3q2-7w_signature");
  return params.toString();
}

/** What the router does to an address on load: read its query, then write it again. */
function canonical(search: string): string {
  return stringifySearch(parseSearch(search));
}

describe("the signed request in a page's address", () => {
  it("would be rewritten by the router if spread over the page's query", () => {
    // The reason it travels as one parameter: ba_param repeats, and the router writes a
    // repeated key as a JSON array; "1e5" would come back as 100000.
    const spread = `?${signedQuery()}`;
    expect(canonical(spread)).not.toBe(spread);
  });

  it("survives the router as one parameter", () => {
    for (const query of [signedQuery(), signedQuery({ prompt: "login consent", state: "true" })]) {
      const address = withRequest("/sign-in", query);
      const search = address.slice(address.indexOf("?"));
      expect(canonical(search)).toBe(search);
      expect(parseSearch(search)).toEqual({ oauth: query });
    }
  });
});

describe("connectRequestOf", () => {
  it("reads the app's request", () => {
    const request = connectRequestOf(signedQuery());
    expect(request).toMatchObject({
      clientId: "https://claude.ai/oauth/mcp-oauth-client-metadata",
      scopes: ["data:read", "offline_access"],
      expiresAt: new Date(1781234567 * 1000),
      signInAgain: false,
    });
    expect(request?.redirectUri?.host).toBe("claude.ai");
    expect(connectRequestOf(signedQuery({ prompt: "login" }))?.signInAgain).toBe(true);
  });

  it("is null without a signature or a client", () => {
    expect(connectRequestOf(undefined)).toBeNull();
    expect(connectRequestOf(42)).toBeNull();
    expect(connectRequestOf("client_id=x")).toBeNull();
    expect(connectRequestOf("sig=x")).toBeNull();
  });
});

describe("authorizeAgain", () => {
  it("sends the app's own request to the authorization endpoint, unsigned", () => {
    const request = connectRequestOf(signedQuery({ prompt: "login consent" }))!;
    const url = new URL(authorizeAgain(request), "https://arcosmos.space");
    expect(url.pathname).toBe("/auth/oauth2/authorize");
    for (const name of ["sig", "exp", "ba_iat", "ba_param"]) {
      expect(url.searchParams.has(name)).toBe(false);
    }
    expect(url.searchParams.get("client_id")).toBe(request.clientId);
    expect(url.searchParams.get("state")).toBe("1e5");
    // Following a sign-in, a request to sign in again is met; asking for consent isn't.
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(
      new URL(
        authorizeAgain(connectRequestOf(signedQuery({ prompt: "login" }))!),
        "https://x",
      ).searchParams.has("prompt"),
    ).toBe(false);
  });
});

describe("how an app is described", () => {
  it("names the host that publishes its metadata, if any", () => {
    expect(clientHost("https://claude.ai/oauth/mcp-oauth-client-metadata")).toBe("claude.ai");
    expect(clientHost("aBcD1234")).toBeNull();
    expect(clientHost("http://insecure.example/client.json")).toBeNull();
  });

  it("says where it sends the browser back", () => {
    expect(returnsTo(new URL("https://claude.ai/api/mcp/auth_callback"))).toBe("claude.ai");
    expect(returnsTo(new URL("http://127.0.0.1:33418/callback"))).toBe("an app on this computer");
    expect(returnsTo(new URL("vscode://vscode.github-authentication/did-authenticate"))).toBe(
      "the app (vscode://)",
    );
    expect(returnsTo(null)).toBeNull();
  });
});
