import { describe, expect, it } from "vite-plus/test";
import { blocksOf } from "./Markdown";

describe("blocksOf", () => {
  it("splits paragraphs on blank lines and joins a paragraph's lines", () => {
    expect(blocksOf("One line\nand the next.\n\nAnother.")).toEqual([
      { kind: "paragraph", text: "One line and the next." },
      { kind: "paragraph", text: "Another." },
    ]);
  });

  it("reads a run of bullets as a list, after a paragraph's lines or not", () => {
    expect(blocksOf("Within v1:\n- new routes;\n- new fields\n  anywhere.\n\nThen.")).toEqual([
      { kind: "paragraph", text: "Within v1:" },
      { kind: "list", items: ["new routes;", "new fields anywhere."] },
      { kind: "paragraph", text: "Then." },
    ]);
  });
});
