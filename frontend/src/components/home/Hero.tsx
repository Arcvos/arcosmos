import { useRef } from "react";
import { ArrowDownIcon } from "lucide-react";
import { Wordmark } from "#/components/brand/Wordmark";
import { Button } from "#/components/ui/button";
import { BlackHoleBackdrop } from "./BlackHoleBackdrop";

export function Hero() {
  const slotRef = useRef<HTMLDivElement>(null);

  return (
    <section className="relative isolate flex min-h-svh flex-col items-center overflow-hidden bg-void">
      <BlackHoleBackdrop slotRef={slotRef} />
      {/* Fades the stars and the disk's glow into the plain background of the next section. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 -z-5 h-20 bg-linear-to-b from-transparent to-void"
      />
      <div className="gutter flex flex-col items-center gap-7 pt-[calc(var(--header-height)+clamp(1.25rem,4svh,3.5rem))] text-center">
        {/*
         * The wordmark stays outside the heading: search engines read its letters ("RCOSMOS",
         * the A being drawn) whatever aria-hidden says, so the heading names Arcosmos in text.
         * It reads "Arcosmos: One API for Astronomical Data", what the site always calls it
         * (SITE_SUMMARY in lib/site.ts), so the name is learned with what it names.
         */}
        <div className="flex flex-col items-center gap-[clamp(0.75rem,1.6vw,1.5rem)]">
          <Wordmark starfill className="text-[clamp(2rem,5.2vw,5.5rem)]" />
          <h1>
            <span className="sr-only">Arcosmos: </span>
            {/* Capped at 15.5em so the title balances onto two lines on wide screens. */}
            <span className="block max-w-[15.5em] font-display text-[clamp(1.75rem,3.6vw,3.75rem)] leading-[0.95] font-black text-balance font-stretch-125% text-white uppercase text-shadow-[0_0_30px_rgb(5_6_12/0.9),0_0_8px_rgb(5_6_12/0.8)]">
              One API for Astronomical Data
            </span>
          </h1>
        </div>
        <p className="text-shadow-void max-w-[52ch] text-lg leading-relaxed text-foreground">
          ESA's Gaia, SIMBAD, VizieR and the NASA Exoplanet Archive in one schema. Ask for any star
          or exoplanet by name: uncertainties kept, every value traced to its catalog release.
        </p>
        <Button asChild size="lg" className="h-12 px-5.5 text-[15px] font-semibold">
          <a href="#api">
            See the API
            <ArrowDownIcon data-icon="inline-end" />
          </a>
        </Button>
      </div>
      {/* The black hole is drawn inside this area, below the text, so nothing covers it. */}
      <div
        ref={slotRef}
        aria-hidden="true"
        className="relative min-h-[clamp(240px,36svh,520px)] w-full flex-1 @container"
      >
        {/*
         * Still frame of the black hole (16 rs wide, 4.9 rs tall, hole centered), shown before
         * scripts load and when WebGL is unavailable, and faded out once the live one runs.
         * Its size mirrors HOLE in BlackHoleBackdrop.tsx: rs = min(slot height / 4.9, slot
         * width * 0.12), so height = min(100%, 58.8cqw). Regenerate it with
         * scripts/render-black-hole-still.mjs after changing the shaders.
         */}
        <img
          src="/black-hole-still.webp"
          alt=""
          width={1920}
          height={588}
          decoding="async"
          className="pointer-events-none absolute top-1/2 left-1/2 aspect-[16/4.9] h-[min(100%,58.8cqw)] w-auto max-w-none -translate-1/2 transition-opacity duration-800 [mask-image:radial-gradient(50%_50%_at_50%_50%,#000_72%,transparent_100%)] in-data-[black-hole=live]:opacity-0"
        />
      </div>
    </section>
  );
}
