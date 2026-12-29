import { describe, expect, it } from "vite-plus/test";
import { aliasesOf, MAX_ALIASES, type Identifier } from "./aliases";

/** "hip:HIP 24436" as the API gives it. */
const ids = (...list: string[]): Identifier[] =>
  list.map((text) => {
    const colon = text.indexOf(":");
    return { namespace: text.slice(0, colon), identifier: text.slice(colon + 1) };
  });

// Each star's identifiers as the API gave them on 2026-12-18, most of them left out.
const RIGEL = ids(
  "name:Rigel",
  "[sc93b]:[SC93b] 101",
  "2mass:2MASS J05143226-0812060",
  "ads:ADS 3823 A",
  "bayer_flamsteed:19 Ori",
  "bayer_flamsteed:bet Ori",
  "bayer_flamsteed:bet Ori A",
  "hd:HD 34085",
  "hic:HIC 24436",
  "hip:HIP 24436",
  "hr:HR 1713",
  "sao:SAO 131907",
  "tic:TIC 231308237",
  "tyc:TYC 5331-1752-1",
);

describe("aliasesOf", () => {
  it("lists a few well-known ones of a famous star's dozens", () => {
    expect(aliasesOf(RIGEL, ["Rigel"])).toEqual([
      "β Ori",
      "HIP 24436",
      "HD 34085",
      "HR 1713",
      "TYC 5331-1752-1",
    ]);
    expect(aliasesOf(RIGEL, ["Rigel"])).toHaveLength(MAX_ALIASES);
  });

  it("counts the IAU's name as a name", () => {
    expect(aliasesOf(ids("name-iau:Malmok", "tic:TIC 181949561"), ["WASP-39"])).toEqual([
      "Malmok",
      "TIC 181949561",
    ]);
  });

  it("puts GJ and Gaia before the rest, and Gaia's newest release before its older ones", () => {
    const proxima = ids(
      "name:Proxima",
      "name:Proxima Cen",
      "name:Proxima Centauri",
      "2mass:2MASS J14294291-6240465",
      "bayer_flamsteed:alf Cen C",
      "gaia:Gaia DR1 1",
      "gaia_dr2:Gaia DR2 5853498713160606720",
      "gaia_dr3:Gaia DR3 5853498713190525696",
      "gaia_dr4:Gaia DR4 5853498713190525696",
      "gj:GJ 551",
      "hip:HIP 70890",
      "variable_star:V645 Cen",
    );
    expect(aliasesOf(proxima, ["Proxima Centauri"])).toEqual([
      "α Cen C",
      "HIP 70890",
      "GJ 551",
      "Gaia DR4 5853498713190525696",
      "V645 Cen",
    ]);
  });

  it("leaves room for the catalogs when a star has several names", () => {
    const polaris = ids(
      "name:Lodestar",
      "name:North Star",
      "name:Polaris",
      "name:Phoenice",
      "bayer_flamsteed:1 UMi",
      "bayer_flamsteed:alf UMi",
      "hd:HD 8890",
      "hip:HIP 11767",
    );
    expect(aliasesOf(polaris, ["Polaris"])).toEqual([
      "Lodestar",
      "Phoenice",
      "α UMi",
      "HIP 11767",
      "HD 8890",
    ]);
  });

  it("knows a host name that is another catalog's designation", () => {
    const pollux = ids("name:HD 62509", "name:Pollux", "gj:GJ 286", "bayer_flamsteed:bet Gem");
    expect(aliasesOf(pollux, ["Pollux"])).toEqual(["β Gem", "HD 62509", "GJ 286"]);
    expect(aliasesOf(ids("name:51 Peg", "name:Helvetios"), ["Helvetios"])).toEqual(["51 Peg"]);
    expect(aliasesOf(ids("name:KOI-351", "kic:KIC 11442793"), ["Kepler-90"])).toEqual([
      "KOI-351",
      "KIC 11442793",
    ]);
  });

  it("skips what the card already says, and other spellings of its title", () => {
    const gaia = ids(
      "gaia_dr4:Gaia DR4 594255660804211712",
      "gaia_dr3:Gaia DR3 594255660804211712",
      "tyc:TYC 825-736-1",
    );
    expect(aliasesOf(gaia, ["TYC 825-736-1", "Gaia DR4 594255660804211712"])).toEqual([
      "Gaia DR3 594255660804211712",
    ]);
    expect(aliasesOf(ids("gj:GJ 412", "hip:HIP 54211"), ["GJ 412 A"])).toEqual(["HIP 54211"]);
    expect(aliasesOf(ids("name:Barnard Star"), ["Barnard's star"])).toEqual([]);
  });
});
