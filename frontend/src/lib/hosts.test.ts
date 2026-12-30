import { describe, expect, it } from "vite-plus/test";
import {
  HOST_REWRITE,
  isLabsHost,
  labsAddressOf,
  labsOriginOf,
  labsRouteOf,
  movedTo,
  siteOriginOf,
} from "./hosts";

/**
 * The Arrow streams the instruments fetch, by their relays' routes (routes/apps/hr/stars[.]arrow.ts
 * is /apps/hr/stars.arrow). Only the file names are read.
 */
const DATA = Object.keys(import.meta.glob("../routes/**/*\\[.\\]arrow.ts")).map((file) =>
  file.slice("../routes".length).replace("[.]", ".").replace(/\.ts$/, ""),
);
const STARS_URL = "/apps/hr/stars.arrow";

const SITE = "https://arcosmos.space";
const LABS = "https://labs.arcosmos.space";

/** The router's reading of an address, as a route's path and query. */
const read = (href: string) => {
  const url = HOST_REWRITE.input({ url: new URL(href) }) ?? new URL(href);
  return `${url.pathname}${url.search}`;
};

/** The router's writing of a route on a host, as the address a link gets. */
const write = (origin: string, route: string) => {
  const url = new URL(route, origin);
  return (HOST_REWRITE.output({ url }) ?? url).href;
};

describe("the two hosts", () => {
  it("are told apart by the first label, the same locally", () => {
    expect(isLabsHost("labs.arcosmos.space")).toBe(true);
    expect(isLabsHost("labs.localhost")).toBe(true);
    expect(isLabsHost("arcosmos.space")).toBe(false);
    expect(isLabsHost("localhost")).toBe(false);
    for (const origin of [SITE, LABS]) {
      expect(labsOriginOf(origin)).toBe(LABS);
      expect(siteOriginOf(origin)).toBe(SITE);
    }
    expect(labsOriginOf("http://localhost:3000")).toBe("http://labs.localhost:3000");
    expect(siteOriginOf("http://labs.localhost:3000")).toBe("http://localhost:3000");
  });
});

describe("an address on the labs' host", () => {
  it("names the labs' routes by their short addresses", () => {
    expect(read(`${LABS}/`)).toBe("/labs");
    expect(read(`${LABS}/hr`)).toBe("/labs/hr");
    expect(read(`${LABS}/pilot`)).toBe("/labs/pilot");
    expect(read(`${LABS}/hr/census?step=2`)).toBe("/labs/hr/census?step=2");
    expect(read(`${LABS}/classroom/assignments/x`)).toBe("/classroom/assignments/x");
    expect(read(`${LABS}/a/k7qm-r2xd`)).toBe("/a/k7qm-r2xd");
  });

  it("serves signing in and the instruments' data as its own", () => {
    expect(read(`${LABS}/sign-in?redirect=/classroom`)).toBe("/sign-in?redirect=/classroom");
    expect(read(`${LABS}/auth/callback/github`)).toBe("/auth/callback/github");
    expect(DATA).toContain(STARS_URL);
    expect(DATA).toContain("/apps/habitable-zone/planets.arrow");
    for (const data of DATA) expect(read(`${LABS}${data}`)).toBe(data);
  });

  it("reads a route's own path as itself", () => {
    expect(read(`${LABS}/labs/hr`)).toBe("/labs/hr");
    expect(labsRouteOf("/labs")).toBe("/labs");
  });

  it("is left alone on the site's host", () => {
    expect(HOST_REWRITE.input({ url: new URL(`${SITE}/apps/hr`) })).toBeUndefined();
    expect(read(`${SITE}/labs/hr`)).toBe("/labs/hr");
  });
});

describe("a link", () => {
  it("to a labs' route is on the labs' host, from either", () => {
    for (const origin of [SITE, LABS]) {
      expect(write(origin, "/labs")).toBe(`${LABS}/`);
      expect(write(origin, "/labs/hr/census?step=2")).toBe(`${LABS}/hr/census?step=2`);
      expect(write(origin, "/classroom")).toBe(`${LABS}/classroom`);
      expect(write(origin, "/a/k7qm-r2xd")).toBe(`${LABS}/a/k7qm-r2xd`);
    }
  });

  it("to any other route is on the site's host, from either", () => {
    for (const origin of [SITE, LABS]) {
      expect(write(origin, "/")).toBe(`${SITE}/`);
      expect(write(origin, "/apps/hr?q=Vega#notes")).toBe(`${SITE}/apps/hr?q=Vega#notes`);
      expect(write(origin, "/privacy")).toBe(`${SITE}/privacy`);
      expect(write(origin, "/accessibility")).toBe(`${SITE}/accessibility`);
    }
  });

  it("to signing in or the instruments' data stays on its own host", () => {
    for (const origin of [SITE, LABS]) {
      expect(write(origin, "/sign-in?redirect=%2Fclassroom")).toBe(
        `${origin}/sign-in?redirect=%2Fclassroom`,
      );
      expect(write(origin, STARS_URL)).toBe(`${origin}${STARS_URL}`);
    }
  });

  it("reads back as the route it was written from", () => {
    for (const route of ["/labs", "/labs/hr", "/labs/hr/census?step=2", "/classroom", "/a/x"]) {
      expect(read(write(SITE, route))).toBe(route);
    }
    expect(labsAddressOf("/apps/hr")).toBeNull();
  });
});

describe("a request on the wrong host", () => {
  it("moves a labs' route from the site's host to the labs'", () => {
    expect(movedTo(new URL(`${SITE}/labs`))).toBe(`${LABS}/`);
    expect(movedTo(new URL(`${SITE}/labs/hr/census?step=2`))).toBe(`${LABS}/hr/census?step=2`);
    expect(movedTo(new URL(`${SITE}/classroom/labs`))).toBe(`${LABS}/classroom/labs`);
    expect(movedTo(new URL(`${SITE}/a/k7qm-r2xd`))).toBe(`${LABS}/a/k7qm-r2xd`);
    expect(movedTo(new URL("http://localhost:3000/labs/hr"))).toBe("http://labs.localhost:3000/hr");
  });

  it("moves a route's own path on the labs' host to its short address", () => {
    expect(movedTo(new URL(`${LABS}/labs/hr?step=2`))).toBe(`${LABS}/hr?step=2`);
    expect(movedTo(new URL(`${LABS}/labs`))).toBe(`${LABS}/`);
  });

  it("leaves everything else where it is", () => {
    for (const href of [
      `${SITE}/`,
      `${SITE}/apps/hr`,
      `${SITE}/sign-in`,
      `${SITE}/labsx`,
      `${LABS}/`,
      `${LABS}/hr/census`,
      `${LABS}/classroom`,
      `${LABS}/_serverFn/abc`,
      `${SITE}/_serverFn/abc`,
    ]) {
      expect(movedTo(new URL(href)), href).toBeNull();
    }
  });
});
