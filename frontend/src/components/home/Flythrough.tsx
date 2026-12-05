import { useEffect, useRef } from "react";
import { fitCanvas, gaussian, seededRandom, startRenderLoop } from "#/lib/canvas";

type Destination = "red-dwarf" | "planetary-system" | "galaxy" | "star-field";

interface ApiCall {
  object: string;
  method: string;
  args: string;
  destination: Destination;
  label: string;
}

/** The example calls the business proposal gives. */
const CALLS: ApiCall[] = [
  {
    object: "stars.",
    method: "nearby()",
    args: '({ target: "Proxima Centauri",\n   radius: "10 ly" })',
    destination: "red-dwarf",
    label: "Proxima Centauri",
  },
  {
    object: "stars.",
    method: "planets()",
    args: '({ target: "TRAPPIST-1" })',
    destination: "planetary-system",
    label: "TRAPPIST-1, seven known planets",
  },
  {
    object: "objects.",
    method: "get()",
    args: '({ name: "Andromeda Galaxy" })',
    destination: "galaxy",
    label: "Andromeda Galaxy",
  },
  {
    object: "exoplanets.",
    method: "search()",
    args: '({ distanceMax: "50 ly",\n   habitabilityCandidate: true })',
    destination: "star-field",
    label: "Habitable-zone candidates",
  },
];

/** TRAPPIST-1 b to h: orbital period (days) and semi-major axis (AU). */
const TRAPPIST_PLANETS = [
  [1.51, 0.0115],
  [2.42, 0.0158],
  [4.05, 0.0223],
  [6.1, 0.0293],
  [9.21, 0.0385],
  [12.35, 0.0469],
  [18.77, 0.0619],
] as const;

const SECONDS_PER_CALL = 6;
const STAR_COUNT = 1300;
const GLYPHS = "0123456789abcdefghjkmnpqrstuvwxyz";
const TAU = Math.PI * 2;

/** How far below each destination its label sits, as a multiple of the destination size. */
const LABEL_OFFSET: Record<Destination, number> = {
  "red-dwarf": 0.75,
  "planetary-system": 0.62,
  galaxy: 1,
  "star-field": 1,
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smoothstep = (x: number) => x * x * (3 - 2 * x);

interface SceneElements {
  object: HTMLElement;
  method: HTMLElement;
  args: HTMLElement;
  label: HTMLElement;
}

function createScene(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, el: SceneElements) {
  const random = seededRandom(3);
  const gauss = gaussian(random);

  // x, y, depth for each star. Depth runs from 1 (far) toward 0 (passing the camera).
  const stars = new Float32Array(STAR_COUNT * 3);
  const respawn = (i: number) => {
    stars[i] = (random() - 0.5) * 2.4;
    stars[i + 1] = (random() - 0.5) * 1.6;
  };
  for (let i = 0; i < STAR_COUNT * 3; i += 3) {
    respawn(i);
    stars[i + 2] = random();
  }

  // The galaxy is drawn once into a sprite: one unit of galaxy radius is GALAXY_UNIT sprite pixels.
  const GALAXY_UNIT = 200;
  const galaxy = document.createElement("canvas");
  galaxy.width = galaxy.height = GALAXY_UNIT * 3;
  const gctx = galaxy.getContext("2d");
  if (gctx) {
    // A steeply inclined spiral, like Andromeda: an exponential disk, two loose arms and a bulge.
    const tilt = -0.62;
    const squash = 0.3;
    for (let i = 0; i < 2600; i++) {
      const kind = random();
      let r: number;
      let theta: number;
      if (kind < 0.55) {
        r = Math.min(1, -Math.log(1 - random()) * 0.28);
        theta = random() * TAU;
      } else if (kind < 0.85) {
        r = 0.15 + random() * 0.85;
        theta = Math.floor(random() * 2) * Math.PI + Math.log(r) * 2 + gauss() * 0.18;
      } else {
        r = Math.abs(gauss()) * 0.08;
        theta = random() * TAU;
      }
      const u = r * Math.cos(theta);
      const v = r * Math.sin(theta) * squash;
      const x = 1.25 * (u * Math.cos(tilt) - v * Math.sin(tilt));
      const y = 1.25 * (u * Math.sin(tilt) + v * Math.cos(tilt));
      gctx.fillStyle = r < 0.12 ? "rgba(255,226,190,.7)" : "rgba(205,220,255,.5)";
      gctx.fillRect(GALAXY_UNIT * (1.5 + x), GALAXY_UNIT * (1.5 + y), 1.3, 1.3);
    }
  }

  // Radial glows are drawn once per color and then scaled, instead of building gradients every frame.
  const glowSprites = new Map<string, HTMLCanvasElement>();
  const glowSprite = (rgb: string) => {
    let sprite = glowSprites.get(rgb);
    if (!sprite) {
      sprite = document.createElement("canvas");
      sprite.width = sprite.height = 256;
      const sctx = sprite.getContext("2d");
      if (sctx) {
        const g = sctx.createRadialGradient(128, 128, 0, 128, 128, 128);
        g.addColorStop(0, `rgba(${rgb},1)`);
        g.addColorStop(0.25, `rgba(${rgb},.35)`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        sctx.fillStyle = g;
        sctx.fillRect(0, 0, 256, 256);
      }
      glowSprites.set(rgb, sprite);
    }
    return sprite;
  };
  const field = Array.from({ length: 13 }, () => [
    (random() - 0.5) * 3.2,
    (random() - 0.5) * 2,
    0.3 + random() * 0.7,
    random() * TAU,
  ]);

  const scramble = (text: string, progress: number) => {
    let out = "";
    for (let i = 0; i < text.length; i++) {
      out += i / text.length < progress ? text[i] : GLYPHS[Math.floor(random() * GLYPHS.length)];
    }
    return out;
  };

  const glow = (x: number, y: number, radius: number, rgb: string, alpha: number) => {
    const outer = ctx.globalAlpha;
    ctx.globalAlpha = outer * alpha;
    ctx.drawImage(glowSprite(rgb), x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = outer;
  };

  const orbit = (
    x: number,
    y: number,
    radius: number,
    angle: number,
    dot: number,
    color: string,
  ) => {
    ctx.strokeStyle = "rgba(255,255,255,.2)";
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * 0.42, 0, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + radius * Math.cos(angle), y + radius * 0.42 * Math.sin(angle), dot, 0, TAU);
    ctx.fill();
  };

  const drawDestination = (
    kind: Destination,
    x: number,
    y: number,
    size: number,
    alpha: number,
    t: number,
    dpr: number,
  ) => {
    if (size <= 0 || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineWidth = dpr;
    if (kind === "red-dwarf") {
      glow(x, y, size * 1.15, "255,110,60", 0.85);
      glow(x, y, size * 0.36, "255,225,200", 1);
    } else if (kind === "planetary-system") {
      glow(x, y, size * 0.55, "255,100,55", 0.85);
      glow(x, y, size * 0.14, "255,225,200", 1);
      for (const [period, axis] of TRAPPIST_PLANETS) {
        orbit(x, y, (size * 1.05 * axis) / 0.0619, (t * 2.2 * 1.51) / period, 2.8 * dpr, "#dfe7ff");
      }
    } else if (kind === "galaxy") {
      glow(x, y, size * 0.6, "255,205,160", 0.8);
      ctx.drawImage(galaxy, x - size * 1.5, y - size * 1.5, size * 3, size * 3);
    } else {
      for (const [fx, fy, scale, phase] of field) {
        const px = x + fx * size * 0.9;
        const py = y + fy * size * 0.8;
        glow(px, py, size * 0.26 * scale, "255,190,140", 0.85);
        orbit(px, py, size * 0.17 * scale, t * 0.9 + phase, 2.2 * dpr, "#b9e4c9");
      }
    }
    ctx.restore();
  };

  let shownCall = -1;
  let glyphTick = -1;
  let typed = -1;
  let labelWidth = 0;

  return (t: number, dt: number) => {
    fitCanvas(canvas, 1.5);
    const W = canvas.width;
    const H = canvas.height;
    const dpr = W / Math.max(1, canvas.clientWidth);
    const portrait = W / H < 0.95;
    const vx = W * (portrait ? 0.62 : 0.74);
    const vy = H * (portrait ? 0.2 : 0.44);
    const focal = Math.min(W, H) * 0.75;

    const index = Math.floor(t / SECONDS_PER_CALL) % CALLS.length;
    const phase = t % SECONDS_PER_CALL;
    const call = CALLS[index];
    const previous = CALLS[(index + CALLS.length - 1) % CALLS.length];

    // Speed spikes as each new call is issued, then settles into a slow drift.
    const speed = 0.035 + 1.7 * Math.exp(-Math.pow((phase - 0.55) / 0.34, 2));
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#05060c";
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";

    // Ten buckets (five brightness levels in two tints) keep stroke calls to ten per frame.
    const paths = Array.from({ length: 10 }, () => new Path2D());
    for (let n = 0; n < STAR_COUNT; n++) {
      const i = n * 3;
      stars[i + 2] -= speed * dt;
      if (stars[i + 2] < 0.03) {
        stars[i + 2] = 1;
        respawn(i);
      }
      const z = stars[i + 2];
      const tail = z + speed * 0.045;
      const level = Math.min(4, Math.floor(Math.pow(clamp01(1 - z), 1.3) * 5));
      const path = paths[level + (n % 3 === 0 ? 5 : 0)];
      path.moveTo(vx + (stars[i] / tail) * focal, vy + (stars[i + 1] / tail) * focal);
      path.lineTo(vx + (stars[i] / z) * focal, vy + (stars[i + 1] / z) * focal);
    }
    paths.forEach((path, n) => {
      const level = n % 5;
      const alpha = 0.2 + level * 0.19;
      ctx.strokeStyle = n < 5 ? `rgba(200,215,255,${alpha})` : `rgba(255,205,165,${alpha})`;
      ctx.lineWidth = (0.7 + level * 0.45) * dpr;
      ctx.stroke(path);
    });

    const size = Math.min(W, H) * (portrait ? 0.25 : 0.34);
    if (phase < 0.5) {
      const e = phase / 0.5;
      drawDestination(previous.destination, vx, vy, size * (1 + e * e * 9), 1 - e, t, dpr);
    }
    const arrival = smoothstep(clamp01((phase - 0.85) / 1.4));
    drawDestination(call.destination, vx, vy, size * arrival, arrival, t, dpr);

    if (index !== shownCall) {
      shownCall = index;
      typed = -1;
      el.label.textContent = call.label;
      labelWidth = el.label.offsetWidth;
    }
    el.label.style.opacity = String(arrival);
    el.label.style.transform = `translate(${vx / dpr - labelWidth / 2}px, ${(vy + size * LABEL_OFFSET[call.destination]) / dpr}px)`;

    const tick = Math.floor(t * 26);
    if (tick !== glyphTick) {
      glyphTick = tick;
      const p = clamp01((phase - 0.1) / 0.45);
      el.object.textContent =
        p >= 1 ? call.object : p <= 0 ? previous.object : scramble(call.object, p);
      el.method.textContent =
        p >= 1 ? call.method : p <= 0 ? previous.method : scramble(call.method, p);
    }
    const chars = Math.floor(call.args.length * clamp01((phase - 0.3) / 0.9));
    if (chars !== typed) {
      typed = chars;
      el.args.textContent = call.args.slice(0, chars);
    }
  };
}

export function Flythrough() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const objectRef = useRef<HTMLSpanElement>(null);
  const methodRef = useRef<HTMLSpanElement>(null);
  const argsRef = useRef<HTMLParagraphElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const object = objectRef.current;
    const method = methodRef.current;
    const args = argsRef.current;
    const label = labelRef.current;
    if (!canvas || !ctx || !object || !method || !args || !label) return;

    const frame = createScene(canvas, ctx, { object, method, args, label });
    const loop = startRenderLoop(canvas, frame, { startTime: 2.6, restTime: 3, maxFps: 60 });
    const resize = new ResizeObserver(() => loop.redraw());
    resize.observe(canvas);
    return () => {
      loop.stop();
      resize.disconnect();
    };
  }, []);

  const first = CALLS[0];
  return (
    <section
      id="api"
      aria-labelledby="api-heading"
      className="relative isolate h-[clamp(560px,92svh,960px)] overflow-hidden bg-void @container-size"
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 -z-10 block h-full w-full"
      />
      {/* Positioned and faded in by the render loop. */}
      <span
        ref={labelRef}
        aria-hidden="true"
        className="absolute top-0 left-0 font-mono text-[13px] leading-[1.2] font-medium whitespace-nowrap opacity-0 text-shadow-[0_0_8px_var(--color-void)]"
      />
      <div className="gutter absolute inset-0 flex flex-col justify-end gap-5 pt-20 pb-8">
        {/* Sized against the section, which is a size container. */}
        <h2
          id="api-heading"
          className="font-mono text-[min(13.4cqw,21cqh)] leading-none font-extrabold tracking-[-0.02em] whitespace-nowrap text-white text-shadow-[0_0_34px_rgb(5_6_12/0.75)]"
        >
          <span className="sr-only">Query stars, exoplanets and objects with one call</span>
          <span aria-hidden="true">
            <span className="block text-cool">astro.</span>
            <span ref={objectRef} className="block text-cool">
              {first.object}
            </span>
            <span ref={methodRef} className="block">
              {first.method}
            </span>
          </span>
        </h2>
        <p
          ref={argsRef}
          aria-hidden="true"
          className="min-h-[4.05em] font-mono text-[clamp(14px,2cqw,25px)] leading-[1.35] font-medium whitespace-pre-wrap text-warm text-shadow-[0_0_10px_var(--color-void)]"
        >
          {first.args}
        </p>
        <p className="text-shadow-void max-w-[46ch] text-lg leading-relaxed text-foreground">
          One call. Arcosmos finds the catalogs, translates the query and returns one clean result.
        </p>
      </div>
    </section>
  );
}
