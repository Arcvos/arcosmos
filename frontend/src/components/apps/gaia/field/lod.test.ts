import { describe, expect, it } from "vite-plus/test";
import type { Vec3 } from "#/components/apps/nearby/space";
import { distanceTo, inView, magnitudeOf, select, type FieldEye } from "./lod";
import { cubeOf, parseIndex } from "./octree";
import { testIndex } from "./testIndex";

const index = parseIndex(testIndex(4, 1000));

function eyeAt(eye: Vec3, forward: Vec3 = [1, 0, 0]): FieldEye {
  const up: Vec3 = [0, 0, 1];
  const right: Vec3 = [
    forward[1] * up[2] - forward[2] * up[1],
    forward[2] * up[0] - forward[0] * up[2],
    forward[0] * up[1] - forward[1] * up[0],
  ];
  return { eye, forward, right, up, focal: 800, width: 1600, height: 900 };
}

const options = { budget: 1e9, faintest: 30, margin: 1, prefetchBudget: 1e9 };

describe("octree", () => {
  it("places a node's cube from its key", () => {
    const root = { min: [-1024, -1024, -1024] as Vec3, edge: 2048 };
    expect(cubeOf("r", root)).toEqual({ center: [0, 0, 0], half: 1024 });
    // Octant 5: x upper, y lower, z upper.
    expect(cubeOf("r5", root)).toEqual({ center: [512, -512, 512], half: 512 });
    expect(cubeOf("r54", root)).toEqual({ center: [768, -768, 256], half: 256 });
  });

  it("links each node to its parent and children", () => {
    const r5 = index.nodes[index.byKey.get("r5")!];
    expect(index.nodes[r5.parent].key).toBe("r");
    expect(r5.children.map((c) => index.nodes[c].key)).toEqual([
      "r50",
      "r51",
      "r52",
      "r53",
      "r54",
      "r55",
      "r56",
      "r57",
    ]);
  });
});

describe("selection", () => {
  it("measures to the nearest point of a cube, zero inside it", () => {
    const r5 = index.nodes[index.byKey.get("r5")!];
    expect(distanceTo(r5, [512, -512, 512])).toBe(0);
    expect(distanceTo(r5, [-100, -512, 512])).toBe(100);
  });

  it("never finds a child brighter than its parent", () => {
    const eye: Vec3 = [300, -20, 15];
    for (const node of index.nodes) {
      if (node.parent < 0) continue;
      expect(magnitudeOf(node, eye)).toBeGreaterThanOrEqual(
        magnitudeOf(index.nodes[node.parent], eye),
      );
    }
  });

  it("keeps out the nodes behind the camera", () => {
    const e = eyeAt([0, 0, 0], [1, 0, 0]);
    const ahead = index.nodes[index.byKey.get("r7")!]; // x upper
    const behind = index.nodes[index.byKey.get("r000")!]; // a small cube about (-900, -900, -900)
    expect(inView(ahead, e)).toBe(true);
    expect(inView(behind, e)).toBe(false);
  });

  it("takes every node it can see when nothing limits it, parents first", () => {
    const s = select(index, eyeAt([0, 0, 0]), options);
    const seen = new Set<number>();
    for (const id of s.wanted) {
      const parent = index.nodes[id].parent;
      if (parent >= 0) expect(seen.has(parent)).toBe(true);
      seen.add(id);
    }
    expect(s.cut).toBe(30);
    expect(s.prefetch).toEqual([]);
  });

  it("stops at the budget, and sets the cutoff where it stopped", () => {
    const s = select(index, eyeAt([10, 0, 0]), { ...options, budget: 20_500 });
    expect(s.stars).toBeLessThanOrEqual(20_500);
    expect(s.wanted.length).toBe(20);
    const taken = s.wanted.map((id) => magnitudeOf(index.nodes[id], [10, 0, 0]));
    // Brightest first, all brighter than the cutoff; the next ones prefetched, past it.
    expect(taken).toEqual([...taken].sort((a, b) => a - b));
    for (const m of taken) expect(m).toBeLessThanOrEqual(s.cut);
    for (const id of s.prefetch) {
      const m = magnitudeOf(index.nodes[id], [10, 0, 0]);
      expect(m).toBeGreaterThanOrEqual(s.cut);
      expect(m).toBeLessThan(s.cut + options.margin);
    }
  });

  it("asks for nothing fainter than the faintest drawn", () => {
    const s = select(index, eyeAt([10, 0, 0]), { ...options, faintest: 0, margin: 0 });
    for (const id of s.wanted) expect(magnitudeOf(index.nodes[id], [10, 0, 0])).toBeLessThan(0);
    expect(s.cut).toBe(0);
  });
});
