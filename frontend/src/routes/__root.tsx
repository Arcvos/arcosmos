import { HeadContent, Link, Scripts, createRootRoute, useMatches } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";
import { AppCards } from "#/components/apps/AppCards";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { LabsFooter, LabsHeader } from "#/components/layout/LabsChrome";
import { SiteFooter } from "#/components/layout/SiteFooter";
import { SiteHeader } from "#/components/layout/SiteHeader";
import { useOnLabsHost } from "#/components/layout/host";
import { labShellOf } from "#/components/labs/shell/route";
import { TooltipProvider } from "#/components/ui/tooltip";
import { HOME_DESCRIPTION, HOME_TITLE } from "#/lib/site";
import { LINK } from "#/components/ui/looks";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      {
        title: HOME_TITLE,
      },
      {
        name: "description",
        content: HOME_DESCRIPTION,
      },
      {
        name: "theme-color",
        content: "#05060c",
      },
    ],
    links: [
      // Rendered from brand/arcosmos-logo.png by scripts/render-favicons.py.
      { rel: "icon", href: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { rel: "icon", type: "image/png", href: "/favicon-192.png", sizes: "192x192" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@125,900&family=IBM+Plex+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400..800&family=Michroma&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
  }),
  shellComponent: RootDocument,
  notFoundComponent: NotFound,
});

/** A page that doesn't exist (a 404): where to go instead, so a stale link still leads somewhere. */
function NotFound() {
  if (useOnLabsHost()) {
    return (
      <ContentPage>
        <PageHeading eyebrow="404" title="Page not found">
          <p>
            There is no page at this address. The{" "}
            <Link to="/labs" className={LINK}>
              labs
            </Link>{" "}
            are a good place to start.
          </p>
        </PageHeading>
      </ContentPage>
    );
  }
  return (
    <ContentPage>
      <PageHeading eyebrow="404" title="Page not found">
        <p>
          There is no page at this address. The apps below are a good place to start, or go to the{" "}
          <Link to="/" className={LINK}>
            home page
          </Link>
          .
        </p>
      </PageHeading>
      <PageSection title="Apps">
        <AppCards />
      </PageSection>
    </ContentPage>
  );
}

function RootDocument({ children }: { children: React.ReactNode }) {
  // A page that takes the whole window, or has a header of its own, has no site header or
  // footer (`siteChrome` in router.tsx). In the labs' layout (routes/_lab.tsx) that is one
  // that gives its frame a `labShell` (the H–R lab's activities don't yet). A page that
  // wasn't found has them, wherever its address was: the router marks the route showing the
  // 404 as `notFound`, or the root, which shows most, as `_notFound`. On the labs' host
  // (lib/hosts.ts) they are the labs' own.
  const siteChrome = useMatches({
    select: (matches) =>
      !matches.some(
        ({ staticData: { siteChrome } }) =>
          siteChrome === false || (siteChrome === "outside-labs" && labShellOf(matches) !== null),
      ) || matches.some((m) => m.status === "notFound" || m._notFound === true),
  });
  const labs = useOnLabsHost();
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        <TooltipProvider delayDuration={150}>
          {siteChrome && (labs ? <LabsHeader /> : <SiteHeader />)}
          {children}
          {siteChrome && (labs ? <LabsFooter /> : <SiteFooter />)}
        </TooltipProvider>
        <TanStackDevtools
          config={{
            position: "bottom-right",
          }}
          plugins={[
            {
              name: "Tanstack Router",
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  );
}
