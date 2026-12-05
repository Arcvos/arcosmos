import { HeadContent, Link, Scripts, createRootRoute } from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { AppCards } from '#/components/apps/AppCards'
import { ContentPage, PageHeading, PageSection } from '#/components/layout/ContentPage'
import { SiteFooter } from '#/components/layout/SiteFooter'
import { SiteHeader } from '#/components/layout/SiteHeader'
import { TooltipProvider } from '#/components/ui/tooltip'

import appCss from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1, viewport-fit=cover',
      },
      {
        title: 'Arcosmos | Ask the sky by name',
      },
      {
        name: 'description',
        content:
          'Look up stars and exoplanets by name. Arcosmos puts Gaia, SIMBAD, VizieR and the NASA Exoplanet Archive behind one API, with every value traced to its source.',
      },
      {
        name: 'theme-color',
        content: '#05060c',
      },
    ],
    links: [
      // Rendered from brand/arcosmos-logo.png by scripts/render-favicons.py.
      { rel: 'icon', href: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { rel: 'icon', type: 'image/png', href: '/favicon-192.png', sizes: '192x192' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@125,900&family=IBM+Plex+Sans:wght@400;500;600&family=JetBrains+Mono:wght@500;800&family=Michroma&display=swap',
      },
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
  }),
  shellComponent: RootDocument,
  notFoundComponent: NotFound,
})

/** A page that doesn't exist (a 404): where to go instead, so a stale link still leads somewhere. */
function NotFound() {
  return (
    <ContentPage>
      <PageHeading eyebrow="404" title="Page not found">
        <p>
          There is no page at this address. The apps below are a good place to start, or go to
          the <Link to="/" className="text-foreground underline underline-offset-4">home page</Link>.
        </p>
      </PageHeading>
      <PageSection title="Apps">
        <AppCards />
      </PageSection>
    </ContentPage>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        <TooltipProvider delayDuration={150}>
          <SiteHeader />
          {children}
          <SiteFooter />
        </TooltipProvider>
        <TanStackDevtools
          config={{
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
