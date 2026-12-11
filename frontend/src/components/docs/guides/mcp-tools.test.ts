import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { MCP_TOOLS } from "./mcp-tools";

/** A file of the API's MCP server. */
function server(path: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../../../../api/src/mcp/${path}`, import.meta.url)),
    "utf8",
  );
}

describe("the MCP guide's tools", () => {
  it("are the server's tools, each once, in the server's order", () => {
    const registered = [...server("tools.ts").matchAll(/registerTool\('(\w+)'/g)].map((m) => m[1]);
    expect(MCP_TOOLS.map((tool) => tool.name)).toEqual(registered);
  });

  it("name the routes each tool calls", () => {
    const source = server("tools.ts");
    for (const tool of MCP_TOOLS) {
      const start = source.indexOf(`registerTool('${tool.name}'`);
      const next = source.indexOf("registerTool(", start + 1);
      const body = source.slice(start, next === -1 ? undefined : next);
      // The paths its calls spell, each parameter as {}: '/sky/cone', `/objects/${…}/cone`.
      const called = [...body.matchAll(/['`](\/[a-z/]*(?:\$\{[^}]*\}[a-z/]*)*)['`]/g)].map((m) =>
        m[1]!.replace(/\$\{[^}]*\}/g, "{}"),
      );
      const routes = tool.routes.map((route) => route.split(" ")[1]!.replace(/\{\w+\}/g, "{}"));
      expect([...called].sort(), tool.name).toEqual([...routes].sort());
    }
  });
});
