import { describe, expect, it } from "vite-plus/test";
import type { Vec3 } from "../stars";
import { FieldLoader, hide, type FieldGpu } from "./loader";
import type { FieldEye } from "./lod";
import { FLAG_HIDDEN, parseIndex, RECORD_BYTES, type OctreeIndexJson } from "./octree";
import { testIndex } from "./testIndex";

const CAPACITY = 1000;
const json = testIndex(5, CAPACITY); // 4,681 nodes, 4.7M stars

/** A server whose requests answer only when the test says, and can be aborted. */
function fakeServer() {
  const keyOf = (url: string) => url.match(/\/(nodes|ids)\/(r\d*)\.bin$/)?.[2] ?? null;
  const open: { url: string; resolve: () => void; signal?: AbortSignal | null }[] = [];
  let aborted = 0;
  let maxOpen = 0;
  const fakeFetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("index.json")) return Promise.resolve(Response.json(json));
    return new Promise<Response>((resolve, reject) => {
      const entry = {
        url,
        signal: init?.signal,
        resolve: () => {
          const body = new ArrayBuffer(CAPACITY * (url.includes("/ids/") ? 8 : RECORD_BYTES));
          resolve(new Response(body));
        },
      };
      open.push(entry);
      maxOpen = Math.max(maxOpen, open.filter((o) => !o.signal?.aborted).length);
      init?.signal?.addEventListener("abort", () => {
        aborted++;
        open.splice(open.indexOf(entry), 1);
        reject(new DOMException("aborted", "AbortError"));
      });
    });
  }) as typeof globalThis.fetch;
  return {
    fetch: fakeFetch,
    keyOf,
    /** Answers every request open now. */
    answer() {
      for (const o of open.splice(0)) o.resolve();
    },
    get open() {
      return open.length;
    },
    get maxOpen() {
      return maxOpen;
    },
    get aborted() {
      return aborted;
    },
  };
}

function fakeGpu() {
  const held = new Map<number, number>();
  let max = 0;
  const gpu: FieldGpu = {
    upload: (id, _bytes, count) => {
      held.set(id, count);
      max = Math.max(
        max,
        [...held.values()].reduce((a, b) => a + b, 0),
      );
    },
    free: (id) => {
      held.delete(id);
    },
  };
  return {
    gpu,
    held,
    get max() {
      return max;
    },
  };
}

function eyeAt(eye: Vec3): FieldEye {
  return {
    eye,
    forward: [1, 0, 0],
    right: [0, -1, 0],
    up: [0, 0, 1],
    focal: 800,
    width: 1600,
    height: 900,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("the field loader", () => {
  it("loads what the camera wants and converges on it once still", async () => {
    const server = fakeServer();
    const gpu = fakeGpu();
    const loader = new FieldLoader({
      base: "/octree",
      gpu: gpu.gpu,
      onChange: () => {},
      fetch: server.fetch,
      budget: 40_000,
      pool: 60_000,
      maxInFlight: 4,
    });
    await loader.start();
    let now = 1000;
    for (let i = 0; i < 200; i++) {
      loader.frame(eyeAt([100, 0, 0]), 50, now);
      server.answer();
      await flush();
      now += 16;
    }
    const { selection, loaded } = loader.debug;
    for (const id of selection!.wanted) expect(loaded).toContain(id);
    expect(server.maxOpen).toBeLessThanOrEqual(4);
    expect(loader.debug.poolStars).toBeLessThanOrEqual(60_000);
    const frame = loader.frame(eyeAt([100, 0, 0]), 50, now + 1000);
    expect(frame.stars).toBeLessThanOrEqual(60_000);
    expect(frame.draws.every((d) => d.alpha === 1)).toBe(true);
  });

  it("stays within its bounds however fast the camera flies", async () => {
    const server = fakeServer();
    const gpu = fakeGpu();
    const pool = 60_000;
    const loader = new FieldLoader({
      base: "/octree",
      gpu: gpu.gpu,
      onChange: () => {},
      fetch: server.fetch,
      budget: 40_000,
      pool,
      maxInFlight: 6,
    });
    await loader.start();
    // Across the whole octree and back in two seconds, the focus 20 pc ahead: 3,000 of its
    // own distances a second. Requests answer three frames late.
    let now = 1000;
    for (let i = 0; i <= 120; i++) {
      const x = -1000 + 2000 * Math.abs(Math.sin((i / 120) * Math.PI));
      loader.frame(eyeAt([x, 0, 0]), 20, now);
      if (i % 3 === 0) server.answer();
      await flush();
      expect(server.open).toBeLessThanOrEqual(6);
      expect(loader.debug.poolStars).toBeLessThanOrEqual(pool);
      now += 16;
    }
    expect(server.maxOpen).toBeLessThanOrEqual(6);
    expect(gpu.max).toBeLessThanOrEqual(pool);
    // Moving that fast, it asked for less.
    expect(loader.debug.speedMag).toBeGreaterThan(2);
    expect(server.aborted).toBeGreaterThan(0);
  });

  it("draws only nodes in view, and fades a new one in", async () => {
    const server = fakeServer();
    const gpu = fakeGpu();
    const loader = new FieldLoader({
      base: "/octree",
      gpu: gpu.gpu,
      onChange: () => {},
      fetch: server.fetch,
      budget: 40_000,
      maxInFlight: 8,
    });
    await loader.start();
    loader.frame(eyeAt([0, 0, 0]), 50, 1000);
    server.answer();
    await flush();
    // Uploaded in the next frame, then fading in over FADE_MS.
    loader.frame(eyeAt([0, 0, 0]), 50, 1016);
    const frame = loader.frame(eyeAt([0, 0, 0]), 50, 1116);
    expect(frame.draws.length).toBeGreaterThan(0);
    for (const d of frame.draws) expect(d.alpha).toBeCloseTo(100 / 400);
    const index = parseIndex(json);
    // Looking along +x from the middle, nothing wholly behind (x < 0) is drawn.
    for (const d of frame.draws) {
      const node = index.nodes[d.id];
      expect(node.center[0] + node.half * Math.sqrt(3)).toBeGreaterThan(0);
    }
  });

  it("reports when there's no octree", async () => {
    const loader = new FieldLoader({
      base: "/none",
      gpu: fakeGpu().gpu,
      onChange: () => {},
      fetch: (() => Promise.resolve(new Response("", { status: 404 }))) as typeof fetch,
    });
    await loader.start();
    expect(loader.status().state).toBe("unavailable");
    expect(loader.frame(eyeAt([0, 0, 0]), 1, 1).draws).toEqual([]);
  });
});

describe("hiding stars drawn elsewhere", () => {
  it("flags the records whose ids are hidden", () => {
    const bytes = new ArrayBuffer(3 * RECORD_BYTES);
    const ids = new BigInt64Array([5n, 6n, 7n]);
    hide(bytes, ids, new Set([6n]));
    const flags = new Uint8Array(bytes);
    expect([flags[18], flags[38], flags[58]]).toEqual([0, FLAG_HIDDEN, 0]);
  });
});

describe("a Gaia DR4 octree", () => {
  it("hides the map's own stars by their DR3 ids, and names its stars by DR4's", async () => {
    const dr4: OctreeIndexJson = {
      ...testIndex(1, 3),
      catalog: "gaia-dr4",
      record: { bytes: RECORD_BYTES, dr3_ids: "dr3/<key>.bin" },
      cut: {
        max_distance_pc: 20_000,
        min_parallax_over_error: 5,
        model_distance: "distance_gspphot",
      },
    };
    const files: Record<string, ArrayBuffer> = {
      "/o/nodes/r.bin": new ArrayBuffer(3 * RECORD_BYTES),
      "/o/ids/r.bin": new BigInt64Array([101n, 102n, 103n]).buffer,
      "/o/dr3/r.bin": new BigInt64Array([5n, 6n, 0n]).buffer,
    };
    const asked: string[] = [];
    const fetch = ((input: RequestInfo | URL) => {
      const url = input instanceof URL ? input.href : typeof input === "string" ? input : input.url;
      asked.push(url);
      if (url === "/o/index.json") return Promise.resolve(Response.json(dr4));
      const body = files[url];
      return Promise.resolve(
        body ? new Response(body.slice(0)) : new Response("", { status: 404 }),
      );
    }) as typeof globalThis.fetch;
    let uploaded: Uint8Array | null = null;
    const loader = new FieldLoader({
      base: "/o",
      gpu: { upload: (_id, bytes) => void (uploaded = new Uint8Array(bytes)), free: () => {} },
      onChange: () => {},
      fetch,
    });
    loader.setHidden({ spheres: [{ center: [0, 0, 0], radius: 10 }], ids: new Set([6n]) });
    await loader.start();
    expect(loader.release).toBe("Gaia DR4");
    expect(loader.status().sample).toEqual({
      release: "Gaia DR4",
      maxDistancePc: 20_000,
      minParallaxOverError: 5,
      modelDistances: true,
    });
    loader.frame(eyeAt([0, 0, 0]), 50, 1000);
    await flush();
    loader.frame(eyeAt([0, 0, 0]), 50, 1016);
    const flags = uploaded! as Uint8Array;
    expect([flags[18], flags[38], flags[58]].map((f) => f & FLAG_HIDDEN)).toEqual([
      0,
      FLAG_HIDDEN,
      0,
    ]);
    expect(asked).toContain("/o/dr3/r.bin");
    // The DR3 ids hide; naming reads the octree's own.
    expect(asked).not.toContain("/o/ids/r.bin");
    expect(await loader.sourceId(0, 1)).toBe(102n);
    expect(asked).toContain("/o/ids/r.bin");
  });

  it("reads a DR3 octree's sample from its slice's cut", () => {
    const index = parseIndex({
      ...testIndex(1, 3),
      source: { cut: { max_distance_pc: 1000, min_parallax_over_error: 5 } },
    });
    expect(index.sample).toEqual({
      release: "Gaia DR3",
      maxDistancePc: 1000,
      minParallaxOverError: 5,
      modelDistances: false,
    });
    expect(index.dr3Ids).toBe(false);
  });
});
