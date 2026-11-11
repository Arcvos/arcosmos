import { gaussian, seededRandom } from "#/lib/canvas";

/**
 * Paints the wordmark's fill, after the Arcosmos logo: violet lettering crossed by a pale
 * Milky Way band with dark dust lanes, scattered with stars. Width and height are in
 * device pixels. The output is seeded, so it looks the same on every visit.
 */
export function paintStarfill(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const random = seededRandom(11);
  const gauss = gaussian(random);
  const unit = height / 100;

  const blob = (x: number, y: number, radius: number, rgba: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, rgba);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  };

  const base = ctx.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0, "#b8a0ff");
  base.addColorStop(0.5, "#8460ff");
  base.addColorStop(1, "#6038ec");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // The galactic band rises from lower left to upper right across the word.
  const bandY = (x: number) => height * (0.95 - 0.8 * (x / width));
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 180; i++) {
    const x = random() * width;
    blob(
      x,
      bandY(x) + gauss() * height * 0.16,
      unit * (14 + random() * 40),
      "rgba(255,190,255,.11)",
    );
  }
  ctx.globalCompositeOperation = "source-over";
  for (let i = 0; i < 110; i++) {
    const x = random() * width;
    blob(
      x,
      bandY(x) + height * 0.06 + gauss() * height * 0.05,
      unit * (5 + random() * 12),
      "rgba(34,10,92,.32)",
    );
  }

  ctx.globalCompositeOperation = "lighter";
  const stars = Math.round((width * height) / (240 * unit * unit));
  for (let i = 0; i < stars; i++) {
    const r = unit * (0.35 + Math.pow(random(), 5) * 1.5);
    ctx.fillStyle =
      random() < 0.8 ? `rgba(255,255,255,${0.45 + random() * 0.55})` : "rgba(225,205,255,.9)";
    ctx.beginPath();
    ctx.arc(random() * width, random() * height, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < Math.max(4, width / (unit * 120)); i++) {
    blob(random() * width, random() * height, unit * (3 + random() * 4), "rgba(245,235,255,.75)");
  }
  return canvas;
}
