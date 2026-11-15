// Scalar's API reference for the Arcosmos API, rendered inside the site. Browser only:
// routes/docs/api.tsx loads this module lazily, on the client, so Scalar's renderer (Vue,
// several megabytes) stays out of the server bundle and off every other page.
import type { ComponentProps } from "react";
import { ApiReferenceReact } from "@scalar/api-reference-react";
import "@scalar/api-reference-react/style.css";
import siteTheme from "./scalar-theme.css?raw";

type Configuration = ComponentProps<typeof ApiReferenceReact>["configuration"];

// A module constant: Scalar reapplies the configuration whenever the object changes.
const CONFIGURATION: Configuration = {
  // Relayed by routes/docs/api/openapi[.]json.ts, which points its servers at the API.
  url: "/docs/api/openapi.json",
  theme: "deepSpace",
  customCss: siteTheme,
  // The site is dark only.
  forceDarkModeState: "dark",
  hideDarkModeToggle: true,
  // The site already loads its fonts; Scalar's default would fetch Inter from its own CDN.
  withDefaultFonts: false,
  // Off on localhost too, where Scalar would otherwise wrap the page in its developer
  // toolbar and enable its AI agent, which sends the document to Scalar.
  showDeveloperTools: "never",
  agent: { disabled: true },
  // Scalar's usage analytics (PostHog).
  telemetry: false,
};

export default function ApiReference() {
  return <ApiReferenceReact configuration={CONFIGURATION} />;
}
