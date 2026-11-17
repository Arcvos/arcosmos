import type { Measurement } from "api/rpc";
import { describe, expect, it } from "vite-plus/test";
import type { Classification } from "#/components/apps/lookup/types";
import { portraitOf } from "./portrait";

/** A SIMBAD type as /classifications returns it, with only the fields the portrait reads. */
function type(
  otype: string,
  path: string[],
  options: { main?: boolean; candidateFor?: string } = {},
) {
  return {
    otype,
    main: options.main ?? false,
    definition: {
      otype,
      description: otype,
      path,
      candidate: !!options.candidateFor,
      candidate_for: options.candidateFor ?? null,
    },
    source: { catalog: "simbad", release: "test", record: "1" },
  } as unknown as Classification;
}

function spectralType(value: string) {
  return {
    quantity: "spectral_type",
    value,
    unit: null,
    uncertainty: null,
    source: { catalog: "simbad", release: "test", record: "1" },
  } as Measurement;
}

const name = (id: string) => id;

describe("portraitOf", () => {
  it("draws an LBV blue, from its spectral type (the Pistol Star)", () => {
    const portrait = portraitOf(
      "star",
      [spectralType("LBV")],
      [type("s*b", ["*", "Ma*", "sg*", "s*b"], { main: true })],
      name,
    );
    expect(portrait).toMatchObject({ kind: "stars", title: "A luminous blue variable" });
    if (portrait?.kind !== "stars") throw new Error("expected stars");
    const [r, , b] = portrait.stars[0].color;
    expect(b).toBeGreaterThan(r);
  });

  it("decides what an object is from its main type, not a secondary one (eta Car)", () => {
    const portrait = portraitOf(
      "star",
      [spectralType("LBV")],
      [
        type("s*b", ["*", "Ma*", "sg*", "s*b"], { main: true }),
        // One paper's claim, as eta Car carries.
        type("Psr", ["*", "Ma*", "N*", "Psr"]),
      ],
      name,
    );
    expect(portrait?.kind).toBe("stars");
  });

  it("draws a pulsar when that is the main type", () => {
    const portrait = portraitOf(
      "star",
      [],
      [type("Psr", ["*", "Ma*", "N*", "Psr"], { main: true })],
      name,
    );
    expect(portrait).toMatchObject({ kind: "neutron_star", pulsar: true });
  });

  it("draws a black hole from its canonical type or main SIMBAD type", () => {
    expect(portraitOf("black_hole", [], [], name)?.kind).toBe("black_hole");
    const candidate = portraitOf(
      null,
      [],
      [type("BH?", ["grv", "BH"], { main: true, candidateFor: "BH" })],
      name,
    );
    expect(candidate).toMatchObject({ kind: "black_hole", candidate: true });
  });

  it("draws nothing for an object whose canonical type isn't stellar", () => {
    // SIMBAD files planets under `*`, and M31 carries a stray `*`.
    expect(portraitOf("planet", [], [type("Pl", ["*", "Pl"], { main: true })], name)).toBeNull();
    expect(
      portraitOf("galaxy", [], [type("*", ["*"]), type("G", ["G"], { main: true })], name),
    ).toBeNull();
  });

  it("adds flares from a secondary type (Proxima Centauri)", () => {
    const portrait = portraitOf(
      "star",
      [spectralType("M5.5Ve")],
      [type("PM*", ["*", "PM*"], { main: true }), type("Er*", ["*", "V*", "Er*"])],
      name,
    );
    expect(portrait).toMatchObject({ kind: "stars", title: "A red dwarf with flares" });
  });
});
