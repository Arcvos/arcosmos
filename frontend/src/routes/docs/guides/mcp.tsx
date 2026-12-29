import { Link, createFileRoute } from "@tanstack/react-router";
import { cn } from "cn";
import { CodeBox } from "#/components/docs/CodeBox";
import { Answer, GuidePage } from "#/components/docs/guides/GuidePage";
import { guideHead } from "#/components/docs/guides/guides";
import { MCP_TOOLS, MCP_URL } from "#/components/docs/guides/mcp-tools";
import { PageSection } from "#/components/layout/ContentPage";
import { Code, List, Note } from "#/components/ui/prose";
import { LINK, WELL } from "#/components/ui/looks";

const TO = "/docs/guides/mcp";

export const Route = createFileRoute("/docs/guides/mcp")({
  head: () => guideHead(TO),
  component: McpGuide,
});

const CLAUDE_CODE_SIGN_IN = `claude mcp add --transport http --scope user arcosmos ${MCP_URL}`;

const CLAUDE_CODE = `claude mcp add --transport http --scope user arcosmos \\
  ${MCP_URL} \\
  --header "Authorization: Bearer $ARCOSMOS_API_KEY"`;

const MCP_JSON_SIGN_IN = `{
  "mcpServers": {
    "arcosmos": { "type": "http", "url": "${MCP_URL}" }
  }
}`;

const MCP_JSON = `{
  "mcpServers": {
    "arcosmos": {
      "type": "http",
      "url": "${MCP_URL}",
      "headers": { "Authorization": "Bearer \${ARCOSMOS_API_KEY}" }
    }
  }
}`;

const CONNECTORS_HELP =
  "https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp";

// Trimmed from get_object's answer for Betelgeuse, as the production API's
// data gives it on 2026-12-29.
const BETELGEUSE = {
  object: {
    id: "ef957432-56ce-418c-b315-f03357c83dac",
    name: "Betelgeuse",
    type: "star",
    type_from: "simbad",
    page: "https://arcosmos.space/objects/ef957432-56ce-418c-b315-f03357c83dac",
  },
  identifiers: ["Betelgeuse", "58 Ori", "alf Ori", "HIP 27989", "HD 39801"],
  identifier_count: 45,
  derived: {
    radius: {
      value: 787.6479564173767,
      unit: "R_sun",
      uncertainty: 54.3319342597717,
      method: "angular_diameter_and_parallax",
      inputs: [
        {
          quantity: "angular_diameter_limb_darkened",
          value: 42.49,
          unit: "mas",
          uncertainty: 0.06,
          reference: "2011A&A...529A.163O",
          catalog: "literature",
        },
        {
          quantity: "parallax",
          value: 5.8,
          unit: "mas",
          uncertainty: 0.4,
          reference: "2025ApJ...978...50M",
          catalog: "literature",
        },
      ],
    },
  },
  values: {
    parallax: {
      value: 6.55,
      unit: "mas",
      uncertainty: 0.83,
      quality: "A",
      reference: "2007A&A...474..653V",
      catalog: "simbad",
      others: 3,
    },
    spectral_type: {
      value: "M1-M2Ia-Iab",
      quality: "B",
      reference: "1989ApJS...71..245K",
      catalog: "simbad",
    },
  },
  catalogs: [
    {
      id: "simbad",
      name: "SIMBAD",
      release: "2026-10-14.2",
      license: "ODbL 1.0 (Open Database License)",
      citation:
        "This research has made use of the SIMBAD database, operated at CDS, Strasbourg, France (Wenger et al. 2000, A&AS 143, 9).",
    },
  ],
};

function McpGuide() {
  return (
    <GuidePage
      to={TO}
      lead={
        <p>
          Arcosmos runs an MCP server at <Code>{MCP_URL}</Code>, so an AI assistant can look up
          stars, planets and galaxies, search the sky, and cite the catalogs it read, without you
          writing any code. A client signs in to your Arcosmos account, or sends an API key, and
          each tool is one of the API's routes, so the answers are the API's own: values as
          published, with their units, uncertainties and sources.
        </p>
      }
    >
      <PageSection id="sign-in" title="Sign in, or use a key">
        <p>
          A client that signs in to MCP servers (Claude's connectors, Claude Code, VS Code) needs
          only the address. The first time, it opens arcosmos.space, where you sign in with GitHub
          or Google and see what the client asks for and where it will send you back. Allow it, and
          it stays connected until you disconnect it on your{" "}
          <Link to="/api-keys" className={LINK}>
            API keys
          </Link>{" "}
          page, where it's listed under Connected apps. It never sees a key, and it doesn't take one
          of your plan's keys.
        </p>
        <p>
          For a client that can't sign in, or a script, send a key instead.{" "}
          <Link to="/api-keys" className={LINK}>
            Create one
          </Link>{" "}
          as{" "}
          <Link to="/docs/guides/getting-started" hash="key" className={LINK}>
            Getting started
          </Link>{" "}
          shows. The setups below read it from the environment variable{" "}
          <Code>ARCOSMOS_API_KEY</Code>, so it stays out of files you might share.
        </p>
      </PageSection>

      <PageSection id="claude-code" title="Claude Code">
        <p>Add the server once, for every project, then sign in:</p>
        <CodeBox code={CLAUDE_CODE_SIGN_IN} lang="bash" label="Copy the command" />
        <p>
          Inside Claude Code, <Code>/mcp</Code> lists it: choose it and Authenticate, and your
          browser opens to sign in. To send a key instead:
        </p>
        <CodeBox code={CLAUDE_CODE} lang="bash" label="Copy the command with a key" />
        <p>
          Your shell puts the key in when you run it, and Claude Code keeps it in its own settings.
          In PowerShell, write it on one line, with <Code>$env:ARCOSMOS_API_KEY</Code>. Leave out{" "}
          <Code>--scope user</Code> to add it to the current project only. <Code>/mcp</Code> shows
          whether it connected.
        </p>
      </PageSection>

      <PageSection id="project" title="A project's .mcp.json">
        <p>
          To share the server with everyone working on a project, put it in <Code>.mcp.json</Code>{" "}
          at the project's root. Claude Code reads it, and so does GitHub Copilot in VS Code. With
          only the address, each person signs in with their own account when the client first
          connects:
        </p>
        <CodeBox code={MCP_JSON_SIGN_IN} lang="json" label="Copy the configuration" />
        <p>
          With a key instead, each client fills in <Code>{"${ARCOSMOS_API_KEY}"}</Code> from the
          environment, so the file can still be committed and each person uses their own key:
        </p>
        <CodeBox code={MCP_JSON} lang="json" label="Copy the configuration with a key" />
        <p>
          Each reads the variable when it starts. VS Code keeps running in the background after its
          windows close, so quit it fully after setting the key, then restart the server (MCP: List
          Servers). If it asks you to sign in although you gave a key, the key it sent wasn't valid,
          or wasn't set when it started.
        </p>
      </PageSection>

      <PageSection id="claude" title="Claude on the web and desktop">
        <p>
          Add Arcosmos as a{" "}
          <a href={CONNECTORS_HELP} target="_blank" rel="noreferrer" className={LINK}>
            custom connector
          </a>
          with the address <Code>{MCP_URL}</Code>. Connecting it opens arcosmos.space to sign in and
          allow it. To send a key instead, choose the sign-in "API key", paste your key, and send it
          as "Authorization: Bearer". Claude connects from Anthropic's servers, not from your
          computer, and keeps its sign-in or the key with the connector.
        </p>
      </PageSection>

      <PageSection id="other-clients" title="Other clients">
        <p>
          Any client that connects to a remote MCP server over Streamable HTTP works, if it signs in
          as MCP's authorization describes or can send a header: give it the address, and the header{" "}
          <Code>Authorization: Bearer &lt;your key&gt;</Code> if it doesn't sign in. The server
          speaks MCP's 2026-07-28 revision and the 2025 revisions before it. It answers no request
          from a web page, so a browser can't call it with your key.
        </p>
      </PageSection>

      <PageSection id="try-it" title="Things to ask">
        <List>
          <li>How big is Betelgeuse compared with the Sun, and how sure is that?</li>
          <li>Which stars are within 10 light-years of Proxima Centauri?</li>
          <li>Which known planets within 50 light-years could be rocky and temperate?</li>
          <li>List TRAPPIST-1's planets, with each one's period, size and temperature.</li>
          <li>What lies within 30 arcseconds of RA 83.8221°, Dec −5.3911°?</li>
        </List>
        <p>
          An assistant finds the object first, then the values it needs, and should name the
          catalogs it read. Ask it to, if it doesn't.
        </p>
      </PageSection>

      <PageSection id="tools" title="The tools">
        <ul className={cn(WELL, "flex flex-col divide-y overflow-hidden")}>
          {MCP_TOOLS.map((tool) => (
            <li key={tool.name} className="flex flex-col gap-1.5 px-4 py-3.5">
              <code className="font-mono text-xs font-semibold text-foreground">{tool.name}</code>
              <p className="text-sm leading-relaxed text-foreground/85">{tool.answers}</p>
              <p className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground">
                {tool.routes.map((route) => (
                  <span key={route}>{route}</span>
                ))}
              </p>
            </li>
          ))}
        </ul>
        <p>
          Every tool only reads. Quantities take a number and a unit, as the API's routes do:{" "}
          <Code>"10 ly"</Code>, <Code>"30 arcsec"</Code>, <Code>"1.6 R_earth"</Code>. Lists give 20
          rows unless asked for more, at most 100, and a <Code>next_cursor</Code> for the next page.
          The{" "}
          <Link to="/docs/api" className={LINK}>
            API reference
          </Link>{" "}
          documents each route a tool calls.
        </p>
      </PageSection>

      <PageSection id="answers" title="What an answer holds">
        <p>
          A tool answers with a summary unless it's asked for <Code>detail: "full"</Code>, the
          route's whole answer. A model reads every word it's given, and the full answer for a
          well-studied star holds every identifier and every catalog's values. The summary keeps:
        </p>
        <List>
          <li>
            one value of each quantity, by catalog: SIMBAD's first, then the NASA Exoplanet
            Archive's, CNS5's, JMDC's and GCNS's. <Code>others</Code> counts the values left out,
            and <Code>get_object</Code>'s <Code>quantities</Code> asks for every value of those
            named;
          </li>
          <li>
            each value whole: its unit, its uncertainty as published, its paper and its catalog.
            Nothing is rounded;
          </li>
          <li>
            values the API derives, with their method and inputs, and Gaia DR4's model values, whose
            names end in <Code>_estimated</Code>;
          </li>
          <li>every catalog drawn on, with its license and how to cite it;</li>
          <li>the object's page on this site, for you to open.</li>
        </List>
        <Answer
          value={BETELGEUSE}
          caption="Part of get_object's answer for Betelgeuse: 6.4 KB in all, 26.5 KB in full"
        />
      </PageSection>

      <PageSection id="errors" title="Errors">
        <p>
          When the API refuses a call, the tool's answer says why, with the API's code, message and
          details, so the assistant can try again: a name several objects share lists the
          candidates, a misspelled name gets suggestions, and a rate limit says how many seconds to
          wait. The codes are those{" "}
          <Link to="/docs/guides/getting-started" hash="errors" className={LINK}>
            Getting started
          </Link>{" "}
          lists. An answer over 150 KB is refused, with a suggestion to ask for fewer rows.
        </p>
      </PageSection>

      <PageSection id="usage" title="Usage and limits">
        <p>
          Each tool call is one request to the API with your key, or as the app you connected: it
          counts toward your month, is held to your plan's rate, and shows on your{" "}
          <Link to="/account" className={LINK}>
            account
          </Link>{" "}
          by route and by key, a connected app under its own name. <Code>resolve_names</Code> and{" "}
          <Code>cross_match</Code> cost one request per 10 names or positions, and listing the tools
          costs nothing.
        </p>
        <Note>
          The free plan allows 10 requests in any 10 seconds, and an assistant that runs several
          tools at once can reach that. The{" "}
          <Link to="/pricing" className={LINK}>
            paid plans
          </Link>{" "}
          allow more.
        </Note>
      </PageSection>

      <PageSection id="limits" title="What the tools can't do yet">
        <List>
          <li>
            Gaia's sources are reached by id (<Code>get_object</Code> on <Code>Gaia DR3 …</Code> or{" "}
            <Code>Gaia DR4 …</Code>, <Code>get_catalog_record</Code>). The sky searches cover
            SIMBAD's objects and the hosted catalogs, not every Gaia source.
          </li>
          <li>
            The 3D searches reach about 100 pc, the nearby-stars catalogs' edge, and a cone's radius
            is at most 1°.
          </li>
          <li>
            SIMBAD's hierarchy, an object's classifications and each planet's published parameter
            sets are in the API, not yet in a tool.
          </li>
        </List>
      </PageSection>
    </GuidePage>
  );
}
