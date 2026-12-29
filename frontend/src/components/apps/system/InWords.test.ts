import { habitableZone } from "@arcosmos/astronomy";
import { describe, expect, it } from "vite-plus/test";
import { outward } from "./InWords";
import type { DiagramPlanet } from "./orbits";

const planet = (name: string, a: number): DiagramPlanet => ({
  id: name,
  name,
  label: name,
  a,
  e: 0,
  period: null,
  radius: null,
  radiusCalculated: false,
});

describe("a system's orbits in words", () => {
  it("go outward with the zone's edges among them, without the edges' distances", () => {
    const zone = habitableZone(5772, 1);
    const said = outward([planet("Mars", 1.5237), planet("Venus", 0.7233)], [], zone);
    expect(said).toEqual([
      "Venus's orbit, 0.723 AU",
      "The wider band begins",
      "The inner band begins",
      "Mars's orbit, 1.52 AU",
      "The inner band ends",
      "The wider band ends",
    ]);
  });
});
