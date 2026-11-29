// A synthetic octree index for the field's tests: every node down to `levels`, each full,
// level L's stars from absolute G 2L - 4 to 2L - 2, so each level is fainter than the last.
import type { OctreeIndexJson } from "./octree";

export function testIndex(levels = 4, capacity = 1000, edge = 2048): OctreeIndexJson {
  const key: string[] = [];
  const walk = (k: string, level: number) => {
    key.push(k);
    if (level + 1 < levels) for (let c = 0; c < 8; c++) walk(k + c, level + 1);
  };
  walk("r", 0);
  key.sort((a, b) => a.length - b.length || a.localeCompare(b));
  const level = key.map((k) => k.length - 1);
  return {
    format: "arcosmos-gaia-octree",
    version: 1,
    root: { min: [-edge / 2, -edge / 2, -edge / 2], edge },
    capacity,
    record: { bytes: 20 },
    stars: key.length * capacity,
    nodes: {
      key,
      count: key.map(() => capacity),
      abs_g_min: level.map((l) => 2 * l - 4),
      abs_g_max: level.map((l) => 2 * l - 2),
      sub_count: key.map(() => 0),
    },
  };
}
