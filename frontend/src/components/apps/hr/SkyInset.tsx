import { useEffect, useMemo, useRef } from "react";
import type { Box, Plotted } from "./plot";
import { kernelOf, toneMap } from "./splat";

/** How far the view is tilted above the galactic plane, radians. */
const TILT = 0.42;
/** How fast it turns by itself, radians a second. */
const TURN = 0.16;
/** The light one star adds at its middle pixel. */
const STAR_LIGHT = 1.3;

/**
 * Where the selected stars are in space: each at its place around the Sun, on galactic axes,
 * in a sphere that turns slowly and can be dragged round. It shows whether a group picked
 * out on the diagram is gathered somewhere or scattered among all the others.
 */
export function SkyInset({
  plotted,
  mask,
  selection,
  reach,
}: {
  plotted: Plotted;
  mask: Uint8Array;
  selection: Box;
  /** The sphere's radius, parsecs: how far the shown stars reach. */
  reach: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const turn = useRef({ angle: 0.6, dragging: false, last: 0 });

  // The selected stars' places and colors, gathered once per selection.
  const selected = useMemo(() => {
    const { all, rows, bpRp, absoluteG, rgb, count } = plotted;
    const places: number[] = [];
    const colors: number[] = [];
    for (let i = 0; i < count; i++) {
      if (!mask[i]) continue;
      const x = bpRp[i];
      const y = absoluteG[i];
      if (x < selection.x0 || x > selection.x1 || y < selection.y0 || y > selection.y1) continue;
      const at = rows[i] * 3;
      places.push(all.position[at], all.position[at + 1], all.position[at + 2]);
      colors.push(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    }
    return { places: Float32Array.from(places), colors: Uint8Array.from(colors) };
  }, [plotted, mask, selection]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let before = 0;
    let sums = new Float32Array(0);
    let image: ImageData | null = null;

    const draw = (time: number) => {
      frame = 0;
      const state = turn.current;
      if (!still && !state.dragging && before) state.angle += ((time - before) / 1000) * TURN;
      before = time;

      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
      const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
      if (canvas.width !== width || canvas.height !== height || !image) {
        canvas.width = width;
        canvas.height = height;
        sums = new Float32Array(width * height * 3);
        image = ctx.createImageData(width, height);
      }
      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(width, height) / 2 - 4 * ratio;
      const scale = radius / reach;
      const cos = Math.cos(state.angle);
      const sin = Math.sin(state.angle);
      const up = Math.cos(TILT);
      const depth = Math.sin(TILT);

      sums.fill(0);
      const { places, colors } = selected;
      const count = colors.length / 3;
      // Fewer stars are each drawn larger, as on the diagram.
      const kernel = kernelOf(
        Math.min(2.2, Math.max(0.7, (3000 / Math.max(count, 1)) ** 0.25)) * ratio,
      );
      const taps = kernel.weight.length;
      for (let i = 0; i < count; i++) {
        const x = places[i * 3];
        const y = places[i * 3 + 1];
        const z = places[i * 3 + 2];
        // Turned about the galactic pole, then seen from a little above the plane.
        const across = x * cos - y * sin;
        const away = x * sin + y * cos;
        const px = Math.floor(cx + across * scale);
        const py = Math.floor(cy - (z * up + away * depth) * scale);
        const r = (colors[i * 3] / 255) * STAR_LIGHT;
        const g = (colors[i * 3 + 1] / 255) * STAR_LIGHT;
        const b = (colors[i * 3 + 2] / 255) * STAR_LIGHT;
        for (let t = 0; t < taps; t++) {
          const tx = px + kernel.dx[t];
          const ty = py + kernel.dy[t];
          if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
          const at = (ty * width + tx) * 3;
          const w = kernel.weight[t];
          sums[at] += r * w;
          sums[at + 1] += g * w;
          sums[at + 2] += b * w;
        }
      }
      toneMap(sums, image.data);
      ctx.putImageData(image, 0, 0);

      // The sphere's outline, the galactic plane through it, and the Sun at its middle.
      ctx.lineWidth = ratio;
      ctx.strokeStyle = "rgba(160, 175, 220, 0.3)";
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(160, 175, 220, 0.2)";
      ctx.beginPath();
      ctx.ellipse(cx, cy, radius, radius * depth, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "rgba(255, 214, 120, 0.95)";
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2 * ratio, 0, Math.PI * 2);
      ctx.fill();

      if (!still && !state.dragging) frame = requestAnimationFrame(draw);
    };
    const request = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const onDown = (event: PointerEvent) => {
      canvas.setPointerCapture(event.pointerId);
      turn.current.dragging = true;
      turn.current.last = event.clientX;
    };
    const onMove = (event: PointerEvent) => {
      const state = turn.current;
      if (!state.dragging) return;
      state.angle += (event.clientX - state.last) * 0.012;
      state.last = event.clientX;
      request();
    };
    const onUp = () => {
      turn.current.dragging = false;
      before = 0;
      request();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    const resize = new ResizeObserver(request);
    resize.observe(canvas);
    request();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
    };
  }, [selected, reach]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`The selected stars' places in space around the Sun, out to ${Math.round(reach)} parsecs`}
      className="aspect-square w-full cursor-grab touch-none rounded-lg bg-void/60 active:cursor-grabbing"
    />
  );
}
