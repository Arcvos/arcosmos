// Stars for the diagram's lab and export tests: a small Plotted made by hand, and the
// situation it gives. Only tests import this.
import { distanceModulusPc } from "@arcosmos/astronomy";
import type { AllStars } from "#/components/apps/neighborhood/allStars";
import { countWithin, type Situation } from "./lab";
import { census, type Plotted } from "./plot";

/**
 * Ten plotted stars: six on the main sequence (one of them Sirius-like, bright), three white
 * dwarfs and a giant, at 2 to 20 parsecs.
 */
export function stars(): Plotted {
  const places: [bpRp: number, absoluteG: number, pc: number][] = [
    [0.0, 1.5, 2],
    [0.8, 4.8, 4],
    [1.5, 7.5, 6],
    [2.4, 10.5, 8],
    [2.9, 12, 9],
    [3.3, 13.5, 12],
    [0.1, 12.5, 5],
    [0.4, 13.2, 14],
    [0.9, 14.6, 18],
    [1.3, 0.6, 20],
  ];
  const n = places.length;
  const all = {
    count: n,
    catalog: new Uint8Array(n).fill(1),
    catalogNames: ["cns5", "gcns"],
    record: BigInt64Array.from(places.map((_, i) => 5853498713190525000n + BigInt(i))),
    planets: Uint8Array.from(places.map((_, i) => (i === 3 ? 2 : 0))),
    gj: new Map([[0, "244"]]),
    component: new Map([[0, "A"]]),
    hip: new Map<number, number>(),
    name: {
      get: (row: number) => (row === 0 ? 'Sirius, "the Dog Star"' : row === 1 ? "=SUM(A1)" : null),
    },
  } as unknown as AllStars;
  return {
    all,
    count: n,
    rows: Uint32Array.from(places.map((_, i) => i)),
    bpRp: Float32Array.from(places.map((p) => p[0])),
    absoluteG: Float32Array.from(places.map((p) => p[1])),
    distance: Float32Array.from(places.map((p) => p[2])),
    apparentG: Float32Array.from(places.map((p) => p[1] + distanceModulusPc(p[2]))),
    parallaxOverError: Float32Array.from(places.map((_, i) => (i === 9 ? NaN : 100))),
    rgb: new Uint8Array(n * 3),
    converted: Uint8Array.from(places.map((_, i) => (i === 0 ? 1 : 0))),
    convertedCount: 1,
    unplotted: 0,
    reach: 20,
  };
}

export const WHITE_DWARF_BOX = { x0: -0.5, x1: 1.5, y0: 11, y1: 16 };

export function situation(overrides: Partial<Situation> = {}): Situation {
  const p = stars();
  const mask = new Uint8Array(p.count).fill(1);
  return {
    census: census(p, mask, null),
    selected: null,
    box: null,
    pick: null,
    within: (pc) => countWithin(p, pc),
    ...overrides,
  };
}
