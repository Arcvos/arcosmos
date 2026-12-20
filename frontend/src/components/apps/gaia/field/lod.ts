// Which of the Gaia field's nodes the camera needs: the level of detail.
//
// A star shows by its apparent magnitude from the camera, and fades out entirely at the
// cutoff (`cut`). A node can show only if its brightest star can, and a node is never
// brighter than its parent (octree.ts), so the nodes are taken brightest-first from the
// root down, as seen from the camera, until the star budget runs out or the next node's
// brightest star falls past the faintest a star may be drawn at. Where the budget ends sets
// the cutoff: every star fainter than the first node left out fades out, so what's left out
// is never missed. The next nodes past the cutoff are prefetched, so that when the camera
// nears them their stars are already loaded and fade in from nothing.
import { distanceModulusPc } from "@arcosmos/astronomy";
import type { Vec3 } from "#/components/apps/nearby/space";
import type { FieldIndex, FieldNode } from "./octree";

/** The camera, heliocentric: where it is and its axes, its focal length and view, CSS pixels. */
export interface FieldEye {
  eye: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  focal: number;
  width: number;
  height: number;
}

export interface Selection {
  /** Nodes to draw, brightest first. */
  wanted: number[];
  /** Nodes to load next, brightest first, not drawn yet. */
  prefetch: number[];
  /** Their stars. */
  stars: number;
  /** The apparent magnitude past which a star fades out. */
  cut: number;
}

export interface SelectOptions {
  /** Stars drawn at most. */
  budget: number;
  /** The faintest apparent magnitude drawn whatever the budget. */
  faintest: number;
  /** How far past the cutoff to prefetch, magnitudes, and how many more stars at most. */
  margin: number;
  prefetchBudget: number;
}

/** Extra room around the view, as a share of its size, so turning finds nodes already there. */
const VIEW_MARGIN = 0.15;
/** The nearest a node is taken to be, pc: the camera inside it. */
const NEAREST = 1e-3;

/** The distance from the eye to the nearest point of a node's cube, pc. */
export function distanceTo(node: FieldNode, eye: Vec3) {
  let sum = 0;
  for (let i = 0; i < 3; i++) {
    const d = Math.abs(eye[i] - node.center[i]) - node.half;
    if (d > 0) sum += d * d;
  }
  return Math.sqrt(sum);
}

/** The apparent magnitude of a node's brightest star, were it at the nearest point of the node. */
export function magnitudeOf(node: FieldNode, eye: Vec3) {
  return node.brightest + distanceModulusPc(Math.max(distanceTo(node, eye), NEAREST));
}

/** Whether a node's cube can be in view: its bounding sphere against the view's sides. */
export function inView(node: FieldNode, e: FieldEye) {
  const v = [node.center[0] - e.eye[0], node.center[1] - e.eye[1], node.center[2] - e.eye[2]];
  const r = node.half * Math.sqrt(3);
  const dot = (a: Vec3) => v[0] * a[0] + v[1] * a[1] + v[2] * a[2];
  const depth = dot(e.forward);
  if (depth < -r) return false;
  const sx = (e.width / 2) * (1 + VIEW_MARGIN);
  const sy = (e.height / 2) * (1 + VIEW_MARGIN);
  // A side plane through the eye: inside when x · focal - depth · s <= 0, scaled to a unit normal.
  const side = (x: number, s: number) => (x * e.focal - depth * s) / Math.hypot(e.focal, s) <= r;
  const x = dot(e.right);
  const y = dot(e.up);
  return side(x, sx) && side(-x, sx) && side(y, sy) && side(-y, sy);
}

/** A binary min-heap of node ids by magnitude. */
class Heap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size() {
    return this.ids.length;
  }
  push(id: number, key: number) {
    let i = this.ids.length;
    this.ids.push(id);
    this.keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= key) break;
      this.ids[i] = this.ids[p];
      this.keys[i] = this.keys[p];
      i = p;
    }
    this.ids[i] = id;
    this.keys[i] = key;
  }
  peekKey() {
    return this.keys[0];
  }
  peekId() {
    return this.ids[0];
  }
  pop(): number {
    const top = this.ids[0];
    const lastId = this.ids.pop()!;
    const lastKey = this.keys.pop()!;
    const n = this.ids.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const c = l + 1 < n && this.keys[l + 1] < this.keys[l] ? l + 1 : l;
        if (this.keys[c] >= lastKey) break;
        this.ids[i] = this.ids[c];
        this.keys[i] = this.keys[c];
        i = c;
      }
      this.ids[i] = lastId;
      this.keys[i] = lastKey;
    }
    return top;
  }
}

export function select(index: FieldIndex, eye: FieldEye, options: SelectOptions): Selection {
  const heap = new Heap();
  const wanted: number[] = [];
  const prefetch: number[] = [];
  let stars = 0;
  let extra = 0;
  let cut = options.faintest;
  let full = false;
  const consider = (id: number) => {
    const node = index.nodes[id];
    if (inView(node, eye)) heap.push(id, magnitudeOf(node, eye.eye));
  };
  consider(index.root);
  while (heap.size) {
    const m = heap.peekKey();
    if (
      !full &&
      (m >= options.faintest || stars + index.nodes[heap.peekId()].count > options.budget)
    ) {
      full = true;
      cut = Math.min(options.faintest, m);
    }
    if (full && (m >= cut + options.margin || extra >= options.prefetchBudget)) break;
    const id = heap.pop();
    const node = index.nodes[id];
    if (full) {
      prefetch.push(id);
      extra += node.count;
    } else {
      wanted.push(id);
      stars += node.count;
    }
    for (const child of node.children) consider(child);
  }
  return { wanted, prefetch, stars, cut };
}
