import { describe, expect, it } from "vite-plus/test";
import { outline, slugOf } from "./topics";

describe("outline", () => {
  it("keeps the first paragraph as the lead and folds the rest under their titles", () => {
    const text = [
      "Searches the table.",
      "Names are matched ignoring case.",
      "**Units.** A distance is a number and `pc`.\nOr `ly`.",
      "A bare number is a 400.",
      "**Derived values.** Each states its method:\n- `distance`;\n- `absolute_g_mag`.",
    ].join("\n\n");
    expect(outline(text)).toEqual({
      lead: "Searches the table.",
      more: "Names are matched ignoring case.",
      topics: [
        {
          title: "Units",
          text: "A distance is a number and `pc`.\nOr `ly`.\n\nA bare number is a 400.",
        },
        {
          title: "Derived values",
          text: "Each states its method:\n- `distance`;\n- `absolute_g_mag`.",
        },
      ],
    });
  });

  it("takes only a bold opening that ends in a full stop for a title", () => {
    const text =
      "Lists objects.\n\n**Positions are as published,** with no proper motion.\n\n**Columns**, in order:";
    expect(outline(text)).toEqual({
      lead: "Lists objects.",
      more: "**Positions are as published,** with no proper motion.\n\n**Columns**, in order:",
      topics: [],
    });
  });

  it("has no lead when the text opens with a titled part", () => {
    expect(outline("**Versioning.** Stable.\n\n")).toEqual({
      lead: "",
      more: "",
      topics: [{ title: "Versioning", text: "Stable." }],
    });
  });
});

describe("slugOf", () => {
  it("writes an anchor from words", () => {
    expect(slugOf("What doesn't change within v1")).toBe("what-doesn-t-change-within-v1");
    expect(slugOf("API keys")).toBe("api-keys");
  });
});
