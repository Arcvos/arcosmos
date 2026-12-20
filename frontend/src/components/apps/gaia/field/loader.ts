// Loads the Gaia field's nodes as the camera needs them, and says which to draw.
//
// Every frame it's asked for, it takes the camera as it is now: which nodes are wanted
// (lod.ts, chosen again whenever the camera has moved) is a function of the camera, never a
// queue of where it has been. So however fast the camera flies, the work stays bounded:
// - fetches in flight are capped (maxInFlight), and one whose node is no longer wanted or
//   prefetched is aborted;
// - the GPU holds at most `pool` stars, the least recently drawn nodes evicted first, never
//   one being drawn;
// - uploads take at most `uploadBytes` a frame, so a burst of arrivals never stalls a frame;
// - moving fast, the faintest magnitude drawn rises, so less detail is asked for.
//
// Nothing pops. The cutoff eases toward where the budget puts it, and a star fades out at it
// (the shaders), so a node dropped from the selection has faded before it stops being drawn.
// A node newly uploaded fades in over FADE_MS, for nodes that arrive later than the camera.
//
// The browser's HTTP cache holds fetched nodes, so a node evicted and wanted again loads fast.
import { distanceModulusPc } from "@arcosmos/astronomy";
import {
  FLAG_HIDDEN,
  FLAG_NO_G,
  parseIndex,
  RECORD_BYTES,
  type FieldIndex,
  type FieldSample,
  type GaiaRelease,
  type OctreeIndexJson,
} from "./octree";
import { DESKTOP_BUDGET, TOUCH_LADDER } from "./budget";
import { inView, magnitudeOf, select, type FieldEye, type Selection } from "./lod";
import { readRecord, type FieldRecord } from "./pick";
import { populatedField, type PopulatedField } from "./places";
import type { FieldRequestKind, FieldRequestLog } from "./requests";
import type { Vec3 } from "#/components/apps/nearby/space";

/** Where the GPU keeps the nodes (starlayer/renderer.ts). */
export interface FieldGpu {
  upload: (id: number, bytes: ArrayBuffer, count: number) => void;
  free: (id: number) => void;
}

/** A node to draw this frame, and how far it has faded in, 0 to 1. */
export interface FieldDraw {
  id: number;
  count: number;
  alpha: number;
}

export interface FieldFrame {
  draws: FieldDraw[];
  /** The apparent magnitude at which a star fades out entirely. */
  cut: number;
  /** Stars drawn. */
  stars: number;
  /** Still fading or uploading: draw another frame. */
  busy: boolean;
  /** Whether it uploaded nodes to the GPU: a frame that measures the upload, not the budget. */
  uploaded: boolean;
}

/** A sphere, heliocentric, pc. */
export interface FieldSphere {
  center: Vec3;
  radius: number;
}

/**
 * A sightline from the Sun along which lies a star the app draws itself, whose Gaia id it
 * doesn't know: the field leaves out any star within `radius` of it at least as bright as
 * `gMax`, wherever along it the octree placed it, since Gaia's distance to a star that bright
 * may be off. The sky's brightest stars are hidden so (bright.ts).
 */
export interface FieldSightline {
  /** A unit vector from the Sun, on the map's galactic axes. */
  direction: Vec3;
  /** Radians. */
  radius: number;
  /** The faintest apparent G left out. */
  gMax: number;
}

/**
 * Stars the app draws itself, to leave out of the field: by Gaia DR3 id, and along
 * sightlines. Those by id lie inside the spheres, and only the nodes touching one fetch their
 * ids to find them: ids/<key>.bin in a DR3 octree, dr3/<key>.bin (each star's DR3
 * counterpart) in a DR4 one.
 */
export interface FieldHidden {
  spheres: readonly FieldSphere[];
  ids: ReadonlySet<bigint>;
  sightlines?: readonly FieldSightline[];
}

/**
 * A field for the map to draw: where its octree is served, what to leave out of it, and
 * where to record its requests.
 */
export interface FieldSpec {
  base: string;
  hidden: FieldHidden | null;
  log?: FieldRequestLog;
  /** A budget the address pins (`?budget=`, budget.ts); else the device's own plan. */
  budget?: number | null;
}

export type FieldState = "loading" | "ready" | "unavailable";

export interface FieldStatus {
  state: FieldState;
  /** The octree's stars. */
  total: number;
  drawn: number;
  nodes: number;
  inFlight: number;
  cut: number;
  /** Which stars the octree holds (index.json), once it has loaded. */
  sample: FieldSample | null;
}

export interface FieldOptions {
  /** Where index.json, nodes/, ids/ and dr3/ are served. */
  base: string;
  gpu: FieldGpu;
  /** A node has arrived, or the index: draw a frame. */
  onChange: () => void;
  fetch?: typeof fetch;
  /** Where to record each request (requests.ts). */
  log?: FieldRequestLog;
  /** Stars drawn at most (setBudget changes it). */
  budget?: number;
  /** Stars the GPU holds at most, drawn or not: by default POOL_SHARE times the budget. */
  pool?: number;
  maxInFlight?: number;
  /** Bytes uploaded to the GPU in one frame at most. */
  uploadBytes?: number;
  /** The faintest apparent magnitude drawn, whatever the budget. */
  faintest?: number;
}

/**
 * Where the octree is served.
 * - In development, `pnpm dev` serves the directory that GAIA_OCTREE_DIR names in
 *   frontend/.env.local (vite.config.ts).
 * - In production it is the public bucket arcosmos-octree, on its own hostname and through
 *   Cloudflare's cache, uploaded by `pnpm ingest gaia-octree-upload` (ingest/README.md).
 *
 * Its files are cached for a year as immutable, so the path names the build: a new build is
 * uploaded under a new version, and this changes with it.
 */
export const FIELD_BASE = import.meta.env.DEV
  ? "/gaia-octree"
  : "https://octree.arcosmos.space/gaia/dr4/v1";

export const FADE_MS = 400;
/** The GPU holds up to this many times the budget: what's drawn, prefetched and fading out. */
const POOL_SHARE = 1.5;
/** How quickly the cutoff follows the budget's, seconds to close most of the gap. */
const CUT_EASE_S = 0.35;
/** Magnitudes past the cutoff to prefetch, and how much of the budget to spend on it. */
const PREFETCH_MARGIN = 1;
const PREFETCH_SHARE = 0.5;
/** Choose the nodes again at least this often while the camera moves, ms. */
const RESELECT_MS = 100;
/**
 * A failed node is asked for again after this long, ms, doubling each time it fails again up
 * to RETRY_MAX_MS.
 */
const RETRY_MS = 5_000;
const RETRY_MAX_MS = 120_000;
/**
 * Moving faster than this many of its own distances from its focus a second, the camera
 * draws less: per doubling of speed beyond it, the faintest star drawn rises SPEED_MAG, up to
 * SPEED_MAX_MAG.
 */
const SPEED_EASY = 0.6;
const SPEED_MAG = 1.2;
const SPEED_MAX_MAG = 4;

interface Loaded {
  count: number;
  uploadedAt: number;
  lastDrawn: number;
}

interface Pending {
  controller: AbortController;
}

/** Nodes whose source ids are kept, for naming the stars picked and hovered (sourceId). */
const ID_CACHE = 24;

/**
 * How far from where it's worked out to be a searched star may lie in the octree (find): pc,
 * plus a share of its distance. The octree stores positions as float32, and the API writes a
 * float32 column with the fewest digits that give it back, so a place worked out from a
 * record lies within about 1e-7 of its distance of the octree's. This is far wider, and only
 * decides which nodes' ids are read: the id decides the star.
 */
const FIND_SLACK_PC = 0.001;
const FIND_SLACK = 1e-6;
/** Nodes whose ids a search reads at most. */
const FIND_NODES = 16;

/** A star the octree holds, found by its source id (FieldLoader.find). */
export interface FieldFound {
  node: number;
  /** Its place in the node: its line in the node's files. */
  index: number;
  record: FieldRecord;
}

export class FieldLoader {
  private readonly o: Required<Omit<FieldOptions, "fetch" | "log">> & {
    fetch: typeof fetch;
    log: FieldRequestLog | null;
  };
  /** Each node's ids, by id, the least recently asked for first. */
  private readonly ids = new Map<number, Promise<BigInt64Array>>();
  private index: FieldIndex | null = null;
  /** Where the index says the stars are, once asked (populated). */
  private where: PopulatedField | null = null;
  /** The index once start() has read it, or null when there is none (or the loader stopped). */
  private readonly indexRead: Promise<FieldIndex | null>;
  private indexSettle: (index: FieldIndex | null) => void = () => {};
  private state: FieldState = "loading";
  private stopped = false;
  private readonly loaded = new Map<number, Loaded>();
  private readonly pending = new Map<number, Pending>();
  private readonly arrived: { id: number; bytes: ArrayBuffer; count: number }[] = [];
  /** Nodes that failed to load: how many times running, and the wait before asking again. */
  private readonly failed = new Map<
    number,
    { times: number; waiting: ReturnType<typeof setTimeout> | null }
  >();
  private poolStars = 0;
  private selection: Selection | null = null;
  private wantedSet = new Set<number>();
  private lastSelect = { at: -Infinity, eye: [NaN, NaN, NaN] as Vec3, forward: [0, 0, 0] as Vec3 };
  private dirty = true;
  private cutShown = NaN;
  private lastFrame = 0;
  private lastEye: Vec3 | null = null;
  private speedMag = 0;
  private hidden: FieldHidden | null = null;
  private drawn = 0;
  private uploadedBytes = 0;

  constructor(options: FieldOptions) {
    const coarse =
      typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
    this.o = {
      budget: coarse ? TOUCH_LADDER[0] : DESKTOP_BUDGET,
      pool: 0,
      maxInFlight: 6,
      uploadBytes: 6 * 1024 * 1024,
      faintest: 17,
      fetch: globalThis.fetch.bind(globalThis),
      ...options,
      log: options.log ?? null,
    };
    if (!this.o.pool) this.o.pool = Math.round(this.o.budget * POOL_SHARE);
    this.indexRead = new Promise((resolve) => (this.indexSettle = resolve));
  }

  /** Fetches one of the octree's files, recording the request in the log. */
  private async request(path: string, kind: FieldRequestKind, signal?: AbortSignal) {
    const entry = this.o.log?.start(path, kind);
    try {
      const res = await this.o.fetch(path, signal ? { signal } : undefined);
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      const bytes = await res.arrayBuffer();
      if (entry) this.o.log!.end(entry, "done", bytes.byteLength);
      return bytes;
    } catch (error) {
      if (entry) this.o.log!.end(entry, signal?.aborted ? "aborted" : "failed");
      throw error;
    }
  }

  async start() {
    try {
      const bytes = await this.request(`${this.o.base}/index.json`, "index");
      const index = parseIndex(JSON.parse(new TextDecoder().decode(bytes)) as OctreeIndexJson);
      if (this.stopped) return;
      this.index = index;
      this.state = "ready";
    } catch (error) {
      if (this.stopped) return;
      console.info("The Gaia field isn't available:", error);
      this.state = "unavailable";
    }
    this.indexSettle(this.index);
    this.o.onChange();
  }

  stop() {
    this.stopped = true;
    this.indexSettle(null);
    for (const p of this.pending.values()) p.controller.abort();
    this.pending.clear();
    for (const f of this.failed.values()) if (f.waiting) clearTimeout(f.waiting);
    this.failed.clear();
  }

  /** Which stars the octree holds, once its index has loaded; null when there's no field. */
  async sample(): Promise<FieldSample | null> {
    return (await this.indexRead)?.sample ?? null;
  }

  /**
   * Finds a star by its source_id (the octree's release), given where it lies: the octree's
   * build placed it (field/place.ts works that out), so it's in one of the nodes whose cubes
   * hold that place. Those whose absolute G range holds the star's are read first, since a
   * node holds its cube's brightest stars that no ancestor holds; their ids are read until
   * the id turns up, then its node's file for the record. Null when the octree doesn't hold it
   * there, or has no index.
   */
  async find(sourceId: bigint, near: Vec3, absG: number | null): Promise<FieldFound | null> {
    const index = await this.indexRead;
    if (!index) return null;
    const slack = FIND_SLACK_PC + FIND_SLACK * Math.hypot(...near);
    for (const id of nodesNear(index, near, slack, absG).slice(0, FIND_NODES)) {
      const ids = await this.nodeIds(id);
      const at = ids.indexOf(sourceId);
      if (at < 0) continue;
      const bytes = await this.request(`${this.o.base}/nodes/${index.nodes[id].key}.bin`, "nodes");
      return { node: id, index: at, record: readRecord(new Uint8Array(bytes, at * RECORD_BYTES)) };
    }
    return null;
  }

  /** A node's key (index.json), as its files are named, if the index has loaded. */
  nodeKey(id: number): string | null {
    return this.index?.nodes[id]?.key ?? null;
  }

  /** Whether the field may draw: its index is loading or loaded, not missing. */
  get available(): boolean {
    return this.state !== "unavailable";
  }

  /** How far from the Sun the octree holds stars, pc: null until its index has loaded, or if it doesn't say. */
  get reach(): number | null {
    return this.index?.sample.maxDistancePc ?? null;
  }

  /** The release the octree's stars and their source ids are from, once the index loads. */
  get release(): GaiaRelease | null {
    return this.index?.sample.release ?? null;
  }

  /**
   * Where the octree's stars are (places.ts), for the movie to fly through: null until the
   * index has loaded. Worked out once.
   */
  populated(): PopulatedField | null {
    if (!this.index) return null;
    this.where ??= populatedField(this.index);
    return this.where;
  }

  /**
   * The source_id of a node's star (the octree's release), by its place in the node: from the
   * node's ids file, fetched once and kept for the last ID_CACHE nodes asked about.
   */
  async sourceId(id: number, star: number): Promise<bigint> {
    const key = this.nodeKey(id);
    if (key === null) throw new Error("The Gaia field's index hasn't loaded.");
    const all = await this.nodeIds(id);
    if (star < 0 || star >= all.length) throw new Error(`ids/${key}.bin has no star ${star}.`);
    return all[star];
  }

  /** A node's source_ids, in its stars' order: fetched once, kept for the last ID_CACHE nodes. */
  private nodeIds(id: number): Promise<BigInt64Array> {
    let ids = this.ids.get(id);
    if (ids) {
      this.ids.delete(id);
    } else {
      ids = this.request(`${this.o.base}/ids/${this.nodeKey(id)}.bin`, "ids").then(
        (bytes) => new BigInt64Array(bytes),
      );
      ids.catch(() => this.ids.delete(id));
    }
    this.keepIds(id, ids);
    return ids;
  }

  private keepIds(id: number, ids: Promise<BigInt64Array>) {
    this.ids.set(id, ids);
    while (this.ids.size > ID_CACHE) this.ids.delete(this.ids.keys().next().value!);
  }

  /** Stars drawn at most. */
  get budget(): number {
    return this.o.budget;
  }

  /** Stars the GPU holds now, drawn or not, and at most. */
  get held(): { stars: number; pool: number } {
    return { stars: this.poolStars, pool: this.o.pool };
  }

  /**
   * Draws at most `budget` stars from the next frame on (budget.ts, BudgetGovernor). The
   * cutoff eases to the new one, so stars fade in or out rather than pop. The pool grows with
   * the budget but never shrinks, so lowering the budget evicts nothing still fading out: it
   * stays POOL_SHARE times the most the budget has been.
   */
  setBudget(budget: number) {
    if (budget === this.o.budget) return;
    this.o.budget = budget;
    this.o.pool = Math.max(this.o.pool, Math.round(budget * POOL_SHARE));
    this.dirty = true;
  }

  status(): FieldStatus {
    return {
      state: this.state,
      total: this.index?.stars ?? 0,
      drawn: this.drawn,
      nodes: this.loaded.size,
      inFlight: this.pending.size,
      cut: this.cutShown,
      sample: this.index?.sample ?? null,
    };
  }

  /**
   * Stars drawn elsewhere, to hide. The nodes a sphere added or dropped touches are loaded
   * again, with them marked; with the same spheres but other ids, every node they touch is;
   * and so are those that may hold a star on a sightline added or dropped. That goes for nodes
   * loaded, loading, and arrived but not yet uploaded, which were marked as they arrived.
   */
  setHidden(hidden: FieldHidden | null) {
    const before = this.hidden;
    this.hidden = hidden;
    if (!this.index) return;
    const key = (s: FieldSphere) => `${s.center.join(",")}:${s.radius}`;
    const was = new Map((before?.ids.size ? before.spheres : []).map((s) => [key(s), s]));
    const is = new Map((hidden?.ids.size ? hidden.spheres : []).map((s) => [key(s), s]));
    let changed = [...was].filter(([k]) => !is.has(k)).map(([, s]) => s);
    changed.push(...[...is].filter(([k]) => !was.has(k)).map(([, s]) => s));
    if (!changed.length && before?.ids !== hidden?.ids) changed = [...is.values()];
    const lineKey = (s: FieldSightline) => `${s.direction.join(",")}:${s.radius}:${s.gMax}`;
    const linesWere = new Map((before?.sightlines ?? []).map((s) => [lineKey(s), s]));
    const linesAre = new Map((hidden?.sightlines ?? []).map((s) => [lineKey(s), s]));
    const lines = [
      ...[...linesWere].filter(([k]) => !linesAre.has(k)).map(([, s]) => s),
      ...[...linesAre].filter(([k]) => !linesWere.has(k)).map(([, s]) => s),
    ];
    const stale = (id: number) => {
      const node = this.index!.nodes[id];
      return touches(node.center, node.half, changed) || sightlinesThrough(node, lines).length > 0;
    };
    for (const id of [...this.loaded.keys(), ...this.pending.keys()]) {
      if (!stale(id)) continue;
      this.evict(id);
      this.pending.get(id)?.controller.abort();
      this.pending.delete(id);
    }
    for (let i = this.arrived.length - 1; i >= 0; i--) {
      if (stale(this.arrived[i].id)) this.arrived.splice(i, 1);
    }
    this.dirty = true;
  }

  /** Whether a node's stars may hold some to hide by id: it touches one of the spheres. */
  private hiding(center: Vec3, half: number) {
    const hidden = this.hidden;
    return hidden !== null && hidden.ids.size > 0 && touches(center, half, hidden.spheres);
  }

  /** What to draw now, for the camera now. `scale` is the camera's distance from its focus, pc. */
  frame(eye: FieldEye, scale: number, now: number): FieldFrame {
    const index = this.index;
    if (!index || this.stopped) {
      return { draws: [], cut: NaN, stars: 0, busy: false, uploaded: false };
    }
    const dt = this.lastFrame ? Math.min(0.25, (now - this.lastFrame) / 1000) : 0;
    this.lastFrame = now;
    this.trackSpeed(eye.eye, scale, dt);

    if (this.shouldSelect(eye, now)) {
      this.selection = select(index, eye, {
        budget: this.o.budget,
        faintest: this.o.faintest - this.speedMag,
        margin: this.speedMag > 0 ? 0 : PREFETCH_MARGIN,
        prefetchBudget: this.speedMag > 0 ? 0 : this.o.budget * PREFETCH_SHARE,
      });
      this.wantedSet = new Set(this.selection.wanted);
      this.lastSelect = { at: now, eye: [...eye.eye], forward: [...eye.forward] };
      this.dirty = false;
      this.abortUnwanted();
    }
    const selection = this.selection!;

    const uploading = this.upload(now, eye.eye);
    if (this.pending.size < this.o.maxInFlight) this.schedule();

    // The cutoff eases toward the selection's.
    const target = selection.cut;
    if (Number.isNaN(this.cutShown)) this.cutShown = target;
    else this.cutShown += (target - this.cutShown) * (1 - Math.exp(-dt / CUT_EASE_S));

    // Every loaded node in view whose brightest star shows at the cutoff shown: what the
    // selection wants, and what it has just dropped while its stars fade out.
    const draws: FieldDraw[] = [];
    let fading = false;
    let stars = 0;
    for (const [id, entry] of this.loaded) {
      const node = index.nodes[id];
      if (magnitudeOf(node, eye.eye) >= this.cutShown || !inView(node, eye)) continue;
      entry.lastDrawn = now;
    }
    this.makeRoom(0, eye.eye);
    for (const [id, entry] of this.loaded) {
      if (entry.lastDrawn !== now) continue;
      const alpha = Math.min(1, (now - entry.uploadedAt) / FADE_MS);
      if (alpha < 1) fading = true;
      draws.push({ id, count: entry.count, alpha });
      stars += entry.count;
    }
    this.drawn = stars;
    const easing = Math.abs(target - this.cutShown) > 0.01;
    return {
      draws,
      cut: this.cutShown,
      stars,
      busy: fading || easing || uploading,
      uploaded: this.uploadedBytes > 0,
    };
  }

  /** How fast the camera moves, in its own distances from its focus a second, as magnitudes to drop. */
  private trackSpeed(eye: Vec3, scale: number, dt: number) {
    if (this.lastEye && dt > 0) {
      const moved = Math.hypot(
        eye[0] - this.lastEye[0],
        eye[1] - this.lastEye[1],
        eye[2] - this.lastEye[2],
      );
      const speed = moved / dt / Math.max(scale, 1e-6);
      const mag =
        speed > SPEED_EASY ? Math.min(SPEED_MAX_MAG, SPEED_MAG * Math.log2(speed / SPEED_EASY)) : 0;
      // Slow to relax, so a pause in a flight doesn't ask for everything at once.
      this.speedMag =
        mag > this.speedMag ? mag : this.speedMag + (mag - this.speedMag) * Math.min(1, dt * 2);
      if (this.speedMag < 0.05) this.speedMag = 0;
    }
    this.lastEye = [...eye];
  }

  private shouldSelect(eye: FieldEye, now: number) {
    if (this.dirty || !this.selection) return true;
    const moved =
      eye.eye.some((v, i) => v !== this.lastSelect.eye[i]) ||
      eye.forward.some((v, i) => v !== this.lastSelect.forward[i]);
    return moved && now - this.lastSelect.at >= RESELECT_MS;
  }

  /** Aborts the fetches whose nodes are neither wanted nor prefetched, and drops such arrivals. */
  private abortUnwanted() {
    const s = this.selection!;
    const keep = new Set([...s.wanted, ...s.prefetch]);
    for (const [id, p] of this.pending) {
      if (!keep.has(id)) {
        p.controller.abort();
        this.pending.delete(id);
      }
    }
    for (let i = this.arrived.length - 1; i >= 0; i--) {
      if (!keep.has(this.arrived[i].id)) this.arrived.splice(i, 1);
    }
  }

  /** Starts fetching what's wanted, then what's prefetched, brightest first, up to the cap. */
  private schedule() {
    const s = this.selection!;
    // What's on its way takes its room already: a prefetched node asked for beyond it would
    // arrive to a full pool.
    let room = this.o.pool - this.poolStars;
    for (const id of this.pending.keys()) room -= this.index!.nodes[id].count;
    for (const a of this.arrived) room -= a.count;
    for (const id of [...s.wanted, ...s.prefetch]) {
      if (this.pending.size >= this.o.maxInFlight) break;
      if (this.loaded.has(id) || this.pending.has(id) || this.arrived.some((a) => a.id === id))
        continue;
      if (this.failed.get(id)?.waiting) continue;
      const count = this.index!.nodes[id].count;
      // Prefetching never evicts: it only fills free room.
      if (!this.wantedSet.has(id) && count > room) continue;
      room -= count;
      this.fetchNode(id);
    }
  }

  private fetchNode(id: number) {
    const index = this.index!;
    const node = index.nodes[id];
    const controller = new AbortController();
    this.pending.set(id, { controller });
    const hidden = this.hiding(node.center, node.half) ? this.hidden : null;
    const lines = sightlinesThrough(node, this.hidden?.sightlines ?? []);
    // The map's own stars are known by Gaia DR3 id: a DR4 octree gives each star's in dr3/.
    const hideBy = index.dr3Ids ? "dr3" : "ids";
    const get = (dir: "nodes" | "ids" | "dr3") =>
      this.request(`${this.o.base}/${dir}/${node.key}.bin`, dir, controller.signal);
    Promise.all([get("nodes"), hidden ? get(hideBy) : Promise.resolve(null)])
      .then(([bytes, ids]) => {
        if (this.pending.get(id)?.controller !== controller) return;
        this.pending.delete(id);
        if (bytes.byteLength !== node.count * RECORD_BYTES) {
          throw new Error(
            `nodes/${node.key}.bin holds ${bytes.byteLength} bytes, not ${node.count} stars`,
          );
        }
        markUnlit(bytes);
        if (lines.length) hideAlong(bytes, lines);
        if (hidden && ids) {
          const all = new BigInt64Array(ids);
          hide(bytes, all, hidden.ids);
          // Kept, so naming one of its stars needs no second fetch.
          if (hideBy === "ids" && !this.ids.has(id)) this.keepIds(id, Promise.resolve(all));
        }
        this.failed.delete(id);
        this.arrived.push({ id, bytes, count: node.count });
        this.o.onChange();
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || this.stopped) return;
        if (this.pending.get(id)?.controller === controller) this.pending.delete(id);
        console.warn("A Gaia field node failed to load:", error);
        this.retryLater(id);
        this.dirty = true;
        this.o.onChange();
      });
  }

  /**
   * Holds a failed node back for a while, then draws a frame, which asks for it again if it's
   * still wanted: with the camera still, nothing else would draw one.
   */
  private retryLater(id: number) {
    const times = (this.failed.get(id)?.times ?? 0) + 1;
    const wait = Math.min(RETRY_MS * 2 ** (times - 1), RETRY_MAX_MS);
    const waiting = setTimeout(() => {
      this.failed.set(id, { times, waiting: null });
      this.o.onChange();
    }, wait);
    this.failed.set(id, { times, waiting });
  }

  /**
   * Uploads arrived nodes still wanted, brightest first, within the frame's byte budget.
   * Returns whether some are left for the next frame.
   */
  private upload(now: number, eye: Vec3) {
    this.uploadedBytes = 0;
    if (!this.arrived.length) return false;
    const s = this.selection!;
    const rank = new Map<number, number>();
    [...s.wanted, ...s.prefetch].forEach((id, i) => rank.set(id, i));
    this.arrived.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
    let bytes = 0;
    while (this.arrived.length && bytes < this.o.uploadBytes) {
      const next = this.arrived[0];
      if (!rank.has(next.id)) {
        this.arrived.shift();
        continue;
      }
      // A prefetched node only fills free room; a wanted one makes room.
      const fits = this.wantedSet.has(next.id)
        ? this.makeRoom(next.count, eye)
        : this.poolStars + next.count <= this.o.pool;
      if (!fits) {
        if (this.wantedSet.has(next.id)) break;
        // Dropped rather than kept waiting for room that may never come, with the map drawing
        // every frame meanwhile. It's asked for again if room comes.
        this.arrived.shift();
        continue;
      }
      this.arrived.shift();
      this.o.gpu.upload(next.id, next.bytes, next.count);
      // Just before now: recently used, but not drawn this frame unless it shows.
      this.loaded.set(next.id, { count: next.count, uploadedAt: now, lastDrawn: now - 1e-3 });
      this.poolStars += next.count;
      bytes += next.bytes.byteLength;
    }
    this.uploadedBytes = bytes;
    return this.arrived.length > 0;
  }

  /**
   * Evicts what the selection doesn't want until `need` more stars fit in the pool: the least
   * recently drawn first, and among those last drawn together (still fading out under the
   * easing cutoff), the faintest first. The budget is smaller than the pool, so the pool never
   * holds more than its size, even for a moment.
   */
  private makeRoom(need: number, eye: Vec3) {
    if (this.poolStars + need <= this.o.pool) return true;
    const nodes = this.index!.nodes;
    const unwanted = [...this.loaded].filter(([id]) => !this.wantedSet.has(id));
    unwanted.sort(
      (a, b) =>
        a[1].lastDrawn - b[1].lastDrawn ||
        magnitudeOf(nodes[b[0]], eye) - magnitudeOf(nodes[a[0]], eye),
    );
    for (const [id] of unwanted) {
      if (this.poolStars + need <= this.o.pool) break;
      this.evict(id);
    }
    return this.poolStars + need <= this.o.pool;
  }

  private evict(id: number) {
    const entry = this.loaded.get(id);
    if (!entry) return;
    this.o.gpu.free(id);
    this.loaded.delete(id);
    this.poolStars -= entry.count;
  }

  /** For tests: what the GPU holds, and what's in flight. */
  get debug() {
    return {
      poolStars: this.poolStars,
      loaded: [...this.loaded.keys()],
      pending: [...this.pending.keys()],
      selection: this.selection,
      speedMag: this.speedMag,
    };
  }
}

/** Marks the records without an absolute G (FLAG_NO_G), in place: the shaders skip them. */
export function markUnlit(bytes: ArrayBuffer) {
  const floats = new Float32Array(bytes);
  const flags = new Uint8Array(bytes);
  const stride = RECORD_BYTES / 4;
  for (let i = 0, n = bytes.byteLength / RECORD_BYTES; i < n; i++) {
    if (Number.isNaN(floats[i * stride + 3])) flags[i * RECORD_BYTES + 18] |= FLAG_NO_G;
  }
}

/** Marks the records whose source_id is in `hidden` (FLAG_HIDDEN), in place. */
export function hide(bytes: ArrayBuffer, ids: BigInt64Array, hidden: ReadonlySet<bigint>) {
  const flags = new Uint8Array(bytes);
  for (let i = 0; i < ids.length; i++) {
    if (hidden.has(ids[i])) flags[i * RECORD_BYTES + 18] |= FLAG_HIDDEN;
  }
}

/**
 * Marks the records along any of the sightlines (FLAG_HIDDEN), in place: within its radius of
 * its direction, and at least as bright as its gMax, from the Sun.
 */
export function hideAlong(bytes: ArrayBuffer, sightlines: readonly FieldSightline[]) {
  const floats = new Float32Array(bytes);
  const flags = new Uint8Array(bytes);
  const stride = RECORD_BYTES / 4;
  const cosines = sightlines.map((s) => Math.cos(s.radius));
  const faintest = Math.max(...sightlines.map((s) => s.gMax));
  for (let i = 0, n = bytes.byteLength / RECORD_BYTES; i < n; i++) {
    const o = i * stride;
    const absG = floats[o + 3];
    if (Number.isNaN(absG)) continue;
    const x = floats[o];
    const y = floats[o + 1];
    const z = floats[o + 2];
    const d = Math.hypot(x, y, z);
    if (d === 0) continue;
    const g = absG + distanceModulusPc(d);
    if (g > faintest) continue;
    for (let s = 0; s < sightlines.length; s++) {
      const line = sightlines[s];
      if (g > line.gMax) continue;
      const [dx, dy, dz] = line.direction;
      if ((x * dx + y * dy + z * dz) / d >= cosines[s]) {
        flags[i * RECORD_BYTES + 18] |= FLAG_HIDDEN;
        break;
      }
    }
  }
}

/**
 * The sightlines along which a node may hold a star to hide: its cube's bounding sphere comes
 * within a sightline's radius of it, and its brightest star, at the cube's nearest point to the
 * Sun, would look at least as bright as the sightline's gMax.
 */
export function sightlinesThrough(
  node: Pick<FieldIndex["nodes"][number], "center" | "half" | "brightest">,
  sightlines: readonly FieldSightline[],
): FieldSightline[] {
  if (!sightlines.length) return [];
  const { center, half } = node;
  let near = 0;
  for (let i = 0; i < 3; i++) {
    const d = Math.abs(center[i]) - half;
    if (d > 0) near += d * d;
  }
  near = Math.sqrt(near);
  // Inside the cube, any star may be as bright as wished.
  const brightest = near > 0 ? node.brightest + distanceModulusPc(near) : -Infinity;
  const far = Math.hypot(...center);
  const bound = half * Math.sqrt(3);
  // How far, as an angle from the Sun, the cube reaches from its center.
  const spread = far > bound ? Math.asin(bound / far) : Math.PI;
  return sightlines.filter((s) => {
    if (brightest > s.gMax) return false;
    if (spread >= Math.PI) return true;
    const [dx, dy, dz] = s.direction;
    const cos = (center[0] * dx + center[1] * dy + center[2] * dz) / far;
    return Math.acos(Math.max(-1, Math.min(1, cos))) <= spread + s.radius;
  });
}

/**
 * The nodes whose cubes touch a sphere around a place, in the order a star placed there is
 * most likely in them: a node holds the brightest stars of its cube that no ancestor holds, so
 * first those whose absolute G range holds the star's (the nearest range, then the shallowest);
 * for a star with no G, which the build ranks last, the deepest first.
 */
export function nodesNear(
  index: FieldIndex,
  near: Vec3,
  radius: number,
  absG: number | null,
): number[] {
  const sphere = [{ center: near, radius }];
  const found: FieldIndex["nodes"] = [];
  const stack = [index.root];
  while (stack.length) {
    const node = index.nodes[stack.pop()!];
    if (!touches(node.center, node.half, sphere)) continue;
    found.push(node);
    stack.push(...node.children);
  }
  const miss = (n: FieldIndex["nodes"][number]) =>
    absG === null ? 0 : Math.max(n.brightest - absG, absG - n.faintest, 0);
  found.sort(
    (a, b) => miss(a) - miss(b) || (absG === null ? b.level - a.level : a.level - b.level),
  );
  return found.map((n) => n.id);
}

/** Whether a cube (its center and half its edge) touches any of the spheres. */
function touches(center: Vec3, half: number, spheres: readonly FieldSphere[]) {
  return spheres.some((s) => {
    let sum = 0;
    for (let i = 0; i < 3; i++) {
      const d = Math.abs(s.center[i] - center[i]) - half;
      if (d > 0) sum += d * d;
    }
    return sum <= s.radius * s.radius;
  });
}
