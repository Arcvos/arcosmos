import { describe, expect, it } from "vite-plus/test";
import {
  canonicalPairKey,
  idPath,
  isObjectId,
  keysOfPair,
  pairKey,
  pairSide,
  pathOf,
  queryOfKey,
  sectionOf,
  slugOf,
} from "./object-paths";

describe("an object's slug", () => {
  it("is the name in lower case, words joined by hyphens", () => {
    expect(slugOf("Betelgeuse")).toBe("betelgeuse");
    expect(slugOf("Proxima Centauri")).toBe("proxima-centauri");
    expect(slugOf("TRAPPIST-1 e")).toBe("trappist-1-e");
    expect(slugOf("HD 209458 b")).toBe("hd-209458-b");
    expect(slugOf("M 31")).toBe("m-31");
  });

  it("drops accents and apostrophes, and runs of punctuation become one hyphen", () => {
    expect(slugOf("Barnard's star")).toBe("barnards-star");
    expect(slugOf("Barnard’s Star")).toBe("barnards-star");
    expect(slugOf("Alcyoné")).toBe("alcyone");
    expect(slugOf("BD+20 2457")).toBe("bd-20-2457");
    expect(slugOf("  Wolf 359 ")).toBe("wolf-359");
  });

  it("keeps a decimal point, and no other", () => {
    expect(slugOf("GJ 639.1 A")).toBe("gj-639.1-a");
    expect(slugOf("mu.01 Sco")).toBe("mu-01-sco");
    expect(slugOf("St. Elmo.")).toBe("st-elmo");
  });

  it("is empty for a name with no Latin letter or digit", () => {
    expect(slugOf("μ")).toBe("");
  });
});

describe("a page's key", () => {
  const id = "0b9a2c1e-6f1d-4a5b-9c3d-2e1f0a9b8c7d";

  it("asks for a slug's words, or an id as it is", () => {
    expect(queryOfKey("trappist-1-e")).toBe("trappist 1 e");
    expect(queryOfKey(id)).toBe(id);
  });

  it("tells an id from a slug", () => {
    expect(isObjectId(id)).toBe(true);
    expect(isObjectId("betelgeuse")).toBe(false);
    // Upper case isn't how the API writes ids, so it's read as a name.
    expect(isObjectId(id.toUpperCase())).toBe(false);
  });
});

describe("an object's section", () => {
  it("puts stars, brown dwarfs and multiple stars under /stars", () => {
    expect(sectionOf("star")).toBe("stars");
    expect(sectionOf("brown_dwarf")).toBe("stars");
    expect(sectionOf("multiple_star")).toBe("stars");
  });

  it("puts planets under /planets, and everything else under /objects", () => {
    expect(sectionOf("planet")).toBe("planets");
    expect(sectionOf("galaxy")).toBe("objects");
    expect(sectionOf(null)).toBe("objects");
  });

  it("gives an unchecked object its id's page", () => {
    const id = "0b9a2c1e-6f1d-4a5b-9c3d-2e1f0a9b8c7d";
    expect(pathOf(idPath({ id, object_type: "planet" }))).toBe(`/planets/${id}`);
    expect(pathOf(idPath({ id }))).toBe(`/objects/${id}`);
  });
});

describe("a comparison's key", () => {
  const id = "0b9a2c1e-6f1d-4a5b-9c3d-2e1f0a9b8c7d";

  it("joins its two sides by -vs-, and splits back into them", () => {
    expect(pairKey("sun", "betelgeuse")).toBe("sun-vs-betelgeuse");
    expect(keysOfPair("sun-vs-betelgeuse")).toEqual(["sun", "betelgeuse"]);
    expect(keysOfPair(pairKey(id, "trappist-1-e"))).toEqual([id, "trappist-1-e"]);
  });

  it("names no pair without exactly two sides", () => {
    expect(keysOfPair("sun")).toBeNull();
    expect(keysOfPair("sun-vs-")).toBeNull();
    expect(keysOfPair("a-vs-b-vs-c")).toBeNull();
  });

  it('gives a side whose key has "vs" as a word its id', () => {
    expect(pairSide("betelgeuse", id)).toBe("betelgeuse");
    expect(pairSide("vs-1", id)).toBe(id);
    expect(pairSide("cas-vs", id)).toBe(id);
    expect(pairSide("vsx-1", id)).toBe("vsx-1");
  });

  it("puts the smaller body first in its canonical form, and equal ones by key", () => {
    expect(canonicalPairKey(["betelgeuse", "sun"], [764, 1])).toBe("sun-vs-betelgeuse");
    expect(canonicalPairKey(["sun", "betelgeuse"], [1, 764])).toBe("sun-vs-betelgeuse");
    expect(canonicalPairKey(["b", "a"], [1, 1])).toBe("a-vs-b");
    expect(canonicalPairKey(["a", "b"], [1, 1])).toBe("a-vs-b");
  });
});
