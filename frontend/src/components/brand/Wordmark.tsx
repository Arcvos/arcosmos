import { useEffect, useRef } from "react";
import { cn } from "cn";
import { paintStarfill } from "./starfill";

/**
 * The Arcosmos wordmark in the logo's style: wide, tracked-out violet letters with a
 * crossbar-less A and a soft glow. As tall as the header has it, or size it with a text-*
 * class. With `starfill`, the letters
 * are filled with a painted starfield, which is only worth it at hero size; otherwise, and
 * until the starfield is painted, they use a plain violet gradient. It is decorative, so the
 * surrounding element supplies the accessible name.
 */
export function Wordmark({
  className,
  starfill = false,
}: {
  className?: string;
  starfill?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !starfill) return;
    let url = "";
    let painted = { width: 0, height: 0 };
    let disposed = false;

    const paint = () => {
      const box = el.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.round(box.width * dpr);
      const height = Math.round(box.height * dpr);
      // Repaint only when the size changes noticeably, not on every pixel of a resize.
      const similar =
        Math.abs(width - painted.width) < width * 0.15 &&
        Math.abs(height - painted.height) < height * 0.15;
      if (!width || !height || similar) return;
      painted = { width, height };
      paintStarfill(width, height).toBlob(
        (blob) => {
          if (!blob || disposed) return;
          const next = URL.createObjectURL(blob);
          el.style.setProperty("--starfill", `url("${next}")`);
          if (url) URL.revokeObjectURL(url);
          url = next;
        },
        "image/webp",
        0.92,
      );
    };

    const resize = new ResizeObserver(paint);
    resize.observe(el);
    return () => {
      disposed = true;
      resize.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [starfill]);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cn(
        // --wordmark-fill is the painted starfield once --starfill is set, else a gradient.
        "[--wordmark-fill:var(--starfill,linear-gradient(180deg,#b8a0ff,#8460ff_50%,#6038ec))]",
        "block bg-(image:--wordmark-fill) bg-size-[100%_100%] bg-clip-text text-transparent",
        "font-brand text-md font-normal tracking-[0.2em] whitespace-nowrap",
        // The negative margin cancels the tracking after the last letter, which would push
        // the word off-center.
        "-mr-[0.2em]",
        "drop-shadow-[0_0_0.02em_rgb(214_196_255/0.9),0_0_0.3em_rgb(124_77_255/0.55)]",
        className,
        // After className: cn drops a leading-* that comes before a text-* size class.
        "leading-none",
      )}
    >
      {/*
       * The logo's crossbar-less A, clipped from a box sized to Michroma's capital A: 1em
       * wide, 0.75em tall, with 0.031em side bearings (plus the tracking on the right).
       */}
      <span className="mr-[0.231em] ml-[0.031em] inline-block h-[0.75em] w-[1em] bg-(image:--wordmark-fill) bg-cover [clip-path:polygon(0_100%,48.5%_0,51.5%_0,100%_100%,88.6%_100%,50%_24%,11.4%_100%)]" />
      RCOSMOS
    </span>
  );
}
