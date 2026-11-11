// Renders public/black-hole-still.webp, the still frame shown before scripts load and on
// devices without hardware WebGL. Run it after changing the black hole shaders:
//
//   pnpm dev:frontend              (in another terminal)
//   node scripts/render-black-hole-still.mjs [browser path]
//
// It opens the running dev server in headless Chrome or Edge with the GPU enabled and
// reduced motion on (so the hero draws a single frame at time 0), then captures the
// hole's slot: 16 x 4.9 shadow radii, centered on the hole, matching the still image in Hero.tsx.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const URL = process.env.URL ?? "http://localhost:3000/";
const OUT = new globalThis.URL("../public/black-hole-still.webp", import.meta.url);
const OUTPUT_WIDTH = 1920;
const CANDIDATES = [
  process.argv[2],
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];
const browser = CANDIDATES.find((path) => path && existsSync(path));
if (!browser) throw new Error("No Chrome or Edge found. Pass the browser path as an argument.");

const profile = mkdtempSync(join(tmpdir(), "black-hole-still-"));
const port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(
  browser,
  [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--hide-scrollbars",
    "--disable-extensions",
    `--user-data-dir=${profile}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === "page")?.webSocketDebuggerUrl;
    } catch {}
    if (!target) await delay(500);
  }
  if (!target) throw new Error("Could not connect to the browser");

  const ws = new WebSocket(target);
  await new Promise((resolve) => ws.addEventListener("open", resolve));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const evaluate = async (expression) =>
    (await send("Runtime.evaluate", { expression, returnByValue: true })).result.result.value;

  // Wide enough that 16 shadow radii fit across the viewport.
  await send("Emulation.setDeviceMetricsOverride", {
    width: 3000,
    height: 1400,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await send("Page.navigate", { url: URL });
  await delay(6000);

  const live = await evaluate(`!!document.querySelector('[data-black-hole="live"]')`);
  if (!live)
    throw new Error("The black hole did not render with WebGL; check that the GPU is available.");

  // Hide everything over the canvas, keeping layout so the slot stays where it is.
  await evaluate(`(() => {
    const style = document.createElement('style');
    style.textContent = '[data-black-hole] > :not(canvas) { visibility: hidden !important; }';
    document.head.append(style);
  })()`);
  await delay(500);

  const slot = await evaluate(`(() => {
    const r = document.querySelector('img[src$="/black-hole-still.webp"]').parentElement.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  })()`);
  const rs = Math.min(slot.height / 4.9, slot.width * 0.12);
  const clip = {
    x: slot.left + slot.width / 2 - 8 * rs,
    y: slot.top + slot.height / 2 - 2.45 * rs,
    width: 16 * rs,
    height: 4.9 * rs,
  };
  const shot = await send("Page.captureScreenshot", {
    format: "webp",
    quality: 86,
    clip: { ...clip, scale: OUTPUT_WIDTH / clip.width },
  });
  const bytes = Buffer.from(shot.result.data, "base64");
  writeFileSync(OUT, bytes);
  console.log(`Wrote ${OUT.pathname} (${Math.round(bytes.length / 1024)} KB)`);
  ws.close();
} finally {
  proc.kill();
  await delay(500);
  rmSync(profile, { recursive: true, force: true });
}
