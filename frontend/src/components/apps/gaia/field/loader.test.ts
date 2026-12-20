import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { Vec3 } from "#/components/apps/nearby/space";
import {
  FieldLoader,
  hide,
  hideAlong,
  sightlinesThrough,
  type FieldGpu,
  type FieldSightline,
} from "./loader";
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
    /** Answers the request open longest. */
    answerOne() {
      open.shift()?.resolve();
    },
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

  it(
    "draws to a new budget, its pool growing with it but never shrinking",
    { timeout: 60_000 },
    async () => {
      const server = fakeServer();
      const gpu = fakeGpu();
      const loader = new FieldLoader({
        base: "/octree",
        gpu: gpu.gpu,
        onChange: () => {},
        fetch: server.fetch,
        budget: 20_000,
        maxInFlight: 8,
      });
      await loader.start();
      let now = 1000;
      const settle = async (frames: number) => {
        let uploaded = false;
        for (let i = 0; i < frames; i++) {
          uploaded = loader.frame(eyeAt([100, 0, 0]), 50, now).uploaded || uploaded;
          server.answer();
          await flush();
          now += 16;
        }
        return uploaded;
      };
      expect(await settle(40)).toBe(true);
      expect(loader.held.pool).toBe(30_000);
      expect(loader.debug.selection!.stars).toBeLessThanOrEqual(20_000);

      loader.setBudget(60_000);
      expect(loader.budget).toBe(60_000);
      expect(loader.held.pool).toBe(90_000);
      await settle(80);
      const more = loader.debug.selection!.stars;
      expect(more).toBeGreaterThan(20_000);
      expect(more).toBeLessThanOrEqual(60_000);
      for (const id of loader.debug.selection!.wanted) expect(loader.debug.loaded).toContain(id);
      // Settled, nothing more to upload.
      expect(loader.frame(eyeAt([100, 0, 0]), 50, now).uploaded).toBe(false);

      // Down again: fewer stars drawn, and the pool keeps its size, so nothing fading is evicted.
      const held = loader.held.stars;
      loader.setBudget(20_000);
      await settle(40);
      expect(loader.debug.selection!.stars).toBeLessThanOrEqual(20_000);
      expect(loader.held.pool).toBe(90_000);
      expect(loader.held.stars).toBe(held);
      expect(gpu.max).toBeLessThanOrEqual(90_000);
    },
  );

  it("comes to rest when not everything prefetched fits", { timeout: 30_000 }, async () => {
    // Answers come one at a time, so nodes are asked for while others are on their way.
    for (const pool of [41_000, 45_000, 60_000]) {
      const server = fakeServer();
      const gpu = fakeGpu();
      const loader = new FieldLoader({
        base: "/octree",
        gpu: gpu.gpu,
        onChange: () => {},
        fetch: server.fetch,
        budget: 40_000,
        pool,
      });
      await loader.start();
      let now = 1000;
      let busy = true;
      for (let i = 0; i < 400; i++) {
        busy = loader.frame(eyeAt([100, 0, 0]), 50, (now += 16)).busy;
        server.answerOne();
        await flush();
      }
      const { wanted, prefetch } = loader.debug.selection!;
      const count = (wanted.length + prefetch.length) * CAPACITY;
      if (pool < 60_000) expect(count).toBeGreaterThan(pool);
      expect(server.open).toBe(0);
      expect(busy).toBe(false);
      for (const id of wanted) expect(loader.debug.loaded).toContain(id);
      expect(gpu.max).toBeLessThanOrEqual(pool);
    }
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

describe("a node that fails to load", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is asked for again with the camera still, less and less often, until it loads", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let up = false;
    let asked = 0;
    const fetch = ((input: RequestInfo | URL) => {
      const url = input instanceof URL ? input.href : typeof input === "string" ? input : input.url;
      if (url.endsWith("index.json")) return Promise.resolve(Response.json(testIndex(1, 3)));
      asked++;
      return Promise.resolve(
        up ? new Response(new ArrayBuffer(3 * RECORD_BYTES)) : new Response("", { status: 503 }),
      );
    }) as typeof globalThis.fetch;
    // As the map does: a frame only when one is asked for, or the last says it's busy.
    let wanted = false;
    const loader = new FieldLoader({
      base: "/o",
      gpu: fakeGpu().gpu,
      onChange: () => (wanted = true),
      fetch,
    });
    await loader.start();
    const pass = async (ms: number) => {
      for (let t = 0; t < ms; t += 100) {
        if (wanted) wanted = loader.frame(eyeAt([0, 0, 0]), 50, performance.now()).busy;
        await vi.advanceTimersByTimeAsync(100);
      }
    };
    await pass(1000);
    expect(asked).toBe(1);
    await pass(5000);
    expect(asked).toBe(2);
    // Ten seconds before the next, not five.
    await pass(7000);
    expect(asked).toBe(2);
    up = true;
    await pass(5000);
    expect(asked).toBe(3);
    expect(loader.debug.loaded).toEqual([0]);
    expect(wanted).toBe(false);
    loader.stop();
  });
});

/** Records at these places, with these absolute G, as a node's file holds them. */
function records(stars: { at: Vec3; absG: number }[]) {
  const bytes = new ArrayBuffer(stars.length * RECORD_BYTES);
  const view = new DataView(bytes);
  stars.forEach(({ at, absG }, i) => {
    at.forEach((v, k) => view.setFloat32(i * RECORD_BYTES + k * 4, v, true));
    view.setFloat32(i * RECORD_BYTES + 12, absG, true);
  });
  return bytes;
}

/** Each record's hidden flag. */
function hiddenOf(bytes: ArrayBuffer | Uint8Array) {
  const flags = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const out: boolean[] = [];
  for (let i = 18; i < flags.byteLength; i += RECORD_BYTES)
    out.push((flags[i] & FLAG_HIDDEN) !== 0);
  return out;
}

const ARCSEC = Math.PI / 180 / 3600;

/** `distance` pc from the Sun, `off` arcseconds from the direction [0.6, 0.8, 0], and as bright as apparent G `g`. */
function along(distance: number, off: number, g: number) {
  const t = off * ARCSEC;
  const at: Vec3 = [
    distance * (0.6 * Math.cos(t) - 0.8 * Math.sin(t)),
    distance * (0.8 * Math.cos(t) + 0.6 * Math.sin(t)),
    0,
  ];
  return { at, absG: g + 5 - 5 * Math.log10(distance) };
}

describe("hiding stars drawn elsewhere", () => {
  it("flags the records whose ids are hidden", () => {
    const bytes = new ArrayBuffer(3 * RECORD_BYTES);
    const ids = new BigInt64Array([5n, 6n, 7n]);
    hide(bytes, ids, new Set([6n]));
    const flags = new Uint8Array(bytes);
    expect([flags[18], flags[38], flags[58]]).toEqual([0, FLAG_HIDDEN, 0]);
  });

  const line: FieldSightline = { direction: [0.6, 0.8, 0], radius: 90 * ARCSEC, gMax: 2.5 };

  it("flags the records on a sightline bright enough, wherever along it they lie", () => {
    const bytes = records([
      along(100, 0, 1),
      along(2000, 60, 2.4),
      along(100, 120, 1),
      along(100, 0, 4),
      { at: [60, 80, 0], absG: NaN },
    ]);
    hideAlong(bytes, [line]);
    expect(hiddenOf(bytes)).toEqual([true, true, false, false, false]);
  });

  it("looks only in the nodes a sightline passes through that may hold a star that bright", () => {
    const toward: FieldSightline = { ...line, direction: [1, 0, 0], gMax: 5 };
    const across: FieldSightline = { ...toward, direction: [0, 1, 0] };
    const node = { center: [1000, 0, 0] as Vec3, half: 10, brightest: -10 };
    expect(sightlinesThrough(node, [toward, across])).toEqual([toward]);
    // Its brightest star, 990 pc away at the nearest, would look fainter than G 5.
    expect(sightlinesThrough({ ...node, brightest: 0 }, [toward])).toEqual([]);
    // A node around the Sun may hold anything in any direction.
    const home = { center: [5, 0, 0] as Vec3, half: 10, brightest: 10 };
    expect(sightlinesThrough(home, [toward, across])).toEqual([toward, across]);
  });

  it("hides along sightlines without reading any ids, and reloads the nodes they change", async () => {
    const asked: string[] = [];
    const file = records([along(100, 0, 1), along(100, 0, 1.2), along(300, 30, 6)]);
    const fetch = ((input: RequestInfo | URL) => {
      const url = input instanceof URL ? input.href : typeof input === "string" ? input : input.url;
      asked.push(url);
      if (url === "/o/index.json") return Promise.resolve(Response.json(testIndex(1, 3)));
      if (url === "/o/nodes/r.bin") return Promise.resolve(new Response(file.slice(0)));
      return Promise.resolve(new Response("", { status: 404 }));
    }) as typeof globalThis.fetch;
    const uploads: Uint8Array[] = [];
    const loader = new FieldLoader({
      base: "/o",
      gpu: { upload: (_id, bytes) => void uploads.push(new Uint8Array(bytes)), free: () => {} },
      onChange: () => {},
      fetch,
    });
    const hidden = { spheres: [], ids: new Set<bigint>() };
    loader.setHidden({ ...hidden, sightlines: [line] });
    await loader.start();
    let now = 1000;
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        loader.frame(eyeAt([0, 0, 0]), 50, (now += 16));
        await flush();
      }
    };
    await settle();
    expect(hiddenOf(uploads.at(-1)!)).toEqual([true, true, false]);
    expect(asked.filter((u) => u.includes("/ids/") || u.includes("/dr3/"))).toEqual([]);
    // A brighter limit: the node is read again, and the star past it stays.
    loader.setHidden({ ...hidden, sightlines: [{ ...line, gMax: 1.1 }] });
    await settle();
    expect(asked.filter((u) => u.endsWith("nodes/r.bin"))).toHaveLength(2);
    expect(hiddenOf(uploads.at(-1)!)).toEqual([true, false, false]);
  });
});

describe("hiding a star whose node is on its way", () => {
  it("hides it too when the node has arrived but isn't uploaded yet", async () => {
    const json = testIndex(1, 3);
    const fetch = ((input: RequestInfo | URL) => {
      const url = input instanceof URL ? input.href : typeof input === "string" ? input : input.url;
      if (url.endsWith("index.json")) return Promise.resolve(Response.json(json));
      return Promise.resolve(
        new Response(
          url.includes("/ids/")
            ? new BigInt64Array([5n, 6n, 7n]).buffer
            : records([along(10, 0, 8), along(20, 0, 8), along(30, 0, 8)]),
        ),
      );
    }) as typeof globalThis.fetch;
    const uploads: Uint8Array[] = [];
    const loader = new FieldLoader({
      base: "/o",
      gpu: { upload: (_id, bytes) => void uploads.push(new Uint8Array(bytes)), free: () => {} },
      onChange: () => {},
      fetch,
    });
    await loader.start();
    loader.frame(eyeAt([0, 0, 0]), 50, 1000);
    await flush();
    // The node is here, marked with nothing hidden, and the map now draws star 7 itself.
    loader.setHidden({ spheres: [{ center: [0, 0, 0], radius: 50 }], ids: new Set([7n]) });
    for (let i = 1; i < 4; i++) {
      loader.frame(eyeAt([0, 0, 0]), 50, 1000 + i * 16);
      await flush();
    }
    expect(uploads).toHaveLength(1);
    expect(hiddenOf(uploads[0])).toEqual([false, false, true]);
  });
});

describe("finding a searched star", () => {
  // Three levels of 4 stars: absolute G -4 to -2 at the root, -2 to 0 below it, 0 to 2 below that.
  const small = testIndex(3, 4);
  const near: Vec3 = [100, -300, 700];
  /** An octree serving a star of id 77 at `near` in node `key`, at place 2, and others elsewhere. */
  function served(key: string, absG: number) {
    const asked: string[] = [];
    const fetch = ((input: RequestInfo | URL) => {
      const url = input instanceof URL ? input.href : typeof input === "string" ? input : input.url;
      asked.push(url);
      if (url === "/o/index.json") return Promise.resolve(Response.json(small));
      const ids = url.match(/^\/o\/ids\/(r\d*)\.bin$/);
      if (ids) {
        const all = new BigInt64Array([1n, 2n, 3n, 4n]);
        if (ids[1] === key) all[2] = 77n;
        return Promise.resolve(new Response(all.buffer));
      }
      if (url === `/o/nodes/${key}.bin`) {
        const bytes = new ArrayBuffer(4 * RECORD_BYTES);
        const view = new DataView(bytes, 2 * RECORD_BYTES);
        near.forEach((v, i) => view.setFloat32(i * 4, v, true));
        view.setFloat32(12, absG, true);
        return Promise.resolve(new Response(bytes));
      }
      return Promise.resolve(new Response("", { status: 404 }));
    }) as typeof globalThis.fetch;
    const loader = new FieldLoader({ base: "/o", gpu: fakeGpu().gpu, onChange: () => {}, fetch });
    return { loader, asked };
  }

  it("reads the ids of the node its absolute G puts it in first", async () => {
    const { loader, asked } = served("r53", 1);
    void loader.start();
    const found = await loader.find(77n, near, 1);
    expect(found).toMatchObject({ index: 2, record: { absG: 1, position: near } });
    expect(loader.nodeKey(found!.node)).toBe("r53");
    expect(asked.filter((u) => u.includes("/ids/"))).toEqual(["/o/ids/r53.bin"]);
  });

  it("goes on to the other nodes around the place when the first lacks it", async () => {
    const { loader, asked } = served("r", 1);
    void loader.start();
    const found = await loader.find(77n, near, 1);
    expect(loader.nodeKey(found!.node)).toBe("r");
    expect(asked.filter((u) => u.includes("/ids/"))).toEqual([
      "/o/ids/r53.bin",
      "/o/ids/r5.bin",
      "/o/ids/r.bin",
    ]);
  });

  it("finds nothing where the octree doesn't hold the id, or there's no field", async () => {
    const { loader } = served("r53", 1);
    void loader.start();
    expect(await loader.find(78n, near, 1)).toBeNull();
    const none = new FieldLoader({
      base: "/none",
      gpu: fakeGpu().gpu,
      onChange: () => {},
      fetch: (() => Promise.resolve(new Response("", { status: 404 }))) as typeof globalThis.fetch,
    });
    void none.start();
    expect(await none.find(77n, near, 1)).toBeNull();
    expect(await none.sample()).toBeNull();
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
