import { useEffect, useRef, type RefObject } from "react";
import { fitCanvas, startRenderLoop } from "#/lib/canvas";
import { createBlackHoleRenderer, type BlackHoleView } from "./blackHoleRenderer";

/**
 * Render at 70% of the screen's resolution and let the browser upscale. The scene is soft
 * glow, so this halves the pixels shaded per frame with little visible difference. Phones'
 * 2x and 3x screens get the same 70%, so they look as sharp as a desktop; pixel ratios above
 * MAX_PIXEL_RATIO (some phones report 3.5 or 4) count as that ratio.
 */
const RENDER_SCALE = 0.7;
const MAX_PIXEL_RATIO = 3;

/** The disk turns slowly, so 30 frames per second looks smooth and costs far less on fast displays. */
const MAX_FPS = 30;

/**
 * Hole geometry in units of the shadow's apparent radius (rs). The hole is centered in its
 * slot, and the slot is HOLE.slotHeightInRs shadow radii tall, which holds the lensed arcs
 * above and below the shadow. On narrow screens rs is capped by width instead.
 * The still image in Hero.tsx mirrors these numbers.
 */
const HOLE = { slotHeightInRs: 4.9, maxRsPerWidth: 0.12 };

/**
 * Animated black hole that fills its positioned parent, with the hole drawn inside the box
 * of `slotRef`. While it runs, the parent gets `data-black-hole="live"`, which hides the
 * still image used before scripts load and on devices without a usable GPU.
 */
export function BlackHoleBackdrop({ slotRef }: { slotRef: RefObject<HTMLElement | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: "high-performance",
      // Returns null instead of a software (CPU) renderer, so weak devices keep the still image.
      failIfMajorPerformanceCaveat: true,
    });
    if (!canvas || !gl) return;

    let renderer: ReturnType<typeof createBlackHoleRenderer>;
    try {
      renderer = createBlackHoleRenderer(gl);
    } catch (error) {
      console.error("Black hole backdrop disabled:", error);
      return;
    }

    let traced = "";
    // Re-traces light paths when the canvas size or the hole's position changes.
    const measure = () => {
      const box = canvas.getBoundingClientRect();
      const slot = slotRef.current?.getBoundingClientRect();
      if (!box.width || !box.height || !slot) return;
      const pixelRatio = fitCanvas(canvas, MAX_PIXEL_RATIO, RENDER_SCALE);
      const rs = Math.min(slot.height / HOLE.slotHeightInRs, slot.width * HOLE.maxRsPerWidth);
      const view: BlackHoleView = {
        centerX: (slot.left + slot.width / 2 - box.left - box.width / 2) / box.height,
        centerY: -(slot.top + slot.height / 2 - box.top - box.height / 2) / box.height,
        shadowRadius: rs / box.height,
      };
      // The ratio is in the key because browser zoom can change it while the canvas size
      // stays the same.
      const key = `${canvas.width}x${canvas.height}@${pixelRatio}:${view.centerX}:${view.centerY}:${view.shadowRadius}`;
      if (key === traced) return;
      traced = key;
      renderer.trace(canvas.width, canvas.height, view, pixelRatio);
    };

    measure();
    const loop = startRenderLoop(canvas, (time) => renderer.draw(time), { maxFps: MAX_FPS });
    const host = canvas.parentElement;
    host?.setAttribute("data-black-hole", "live");
    const resize = new ResizeObserver(() => {
      measure();
      loop.redraw();
    });
    resize.observe(canvas);
    if (slotRef.current) resize.observe(slotRef.current);

    return () => {
      loop.stop();
      resize.disconnect();
      host?.removeAttribute("data-black-hole");
    };
  }, [slotRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 -z-10 block h-full w-full"
    />
  );
}
