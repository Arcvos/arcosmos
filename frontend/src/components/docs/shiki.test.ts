import { describe, expect, it } from "vite-plus/test";
import { EXAMPLES, curlOf } from "./guides/examples";
import type { Lang } from "./highlight";
import { tokensOf } from "./shiki";

function text(code: string, lang: Lang) {
  return tokensOf(code, lang)
    .map((line) => line.map((t) => t.content).join(""))
    .join("\n");
}

function colorOf(code: string, lang: Lang, content: string) {
  return tokensOf(code, lang)
    .flat()
    .find((t) => t.content === content)?.color;
}

describe("highlighting", () => {
  it("keeps every character of the code, in order", () => {
    for (const example of Object.values(EXAMPLES)) {
      expect(text(example.ts, "ts")).toBe(example.ts);
      expect(text(example.python, "python")).toBe(example.python);
      const curl = curlOf(example.request);
      expect(text(curl, "bash")).toBe(curl);
    }
  });

  it("colors code as VS Code's Dark+ does", () => {
    const ts = `const astro = new Arcosmos(); // reads ARCOSMOS_API_KEY\nawait astro.objects.get("Vega");`;
    expect(colorOf(ts, "ts", "const")?.toLowerCase()).toBe("#569cd6");
    expect(colorOf(ts, "ts", "get")?.toLowerCase()).toBe("#dcdcaa");
    const string = tokensOf(ts, "ts")
      .flat()
      .find((t) => t.content.includes("Vega"));
    expect(string?.color?.toLowerCase()).toBe("#ce9178");
    const comment = tokensOf(ts, "ts")
      .flat()
      .find((t) => t.content.includes("reads"));
    expect(comment?.color?.toLowerCase()).toBe("#6a9955");
    expect(colorOf(`print(answer["data"])`, "python", "print")?.toLowerCase()).toBe("#dcdcaa");
    expect(colorOf(`{ "ra": 88.79 }`, "json", "88.79")?.toLowerCase()).toBe("#b5cea8");
  });
});
