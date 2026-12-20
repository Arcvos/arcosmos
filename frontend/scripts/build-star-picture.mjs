// Draws public/classroom/hr-stars.webp: every star the H–R diagram opens on, alone on black,
// with no axes. A professor's results draw the boxes a class drew over it
// (components/classroom/BoxPlot.tsx), where the stars themselves would be a 12 MB download.
// It covers exactly the diagram's opening view (HOME in components/apps/hr/plot.ts), so draw
// it again when that changes, or when a nearby-stars release does.
//
//   pnpm dev            (the frontend on http://localhost:3000, and the API)
//   node frontend/scripts/build-star-picture.mjs [--site <url>]
//
// The diagram's own code draws it, on the processor (painter.ts's cpuStars), in headless
// Chrome, which imports that code from the dev server. Chrome or Edge is found in its usual
// place, or named by CHROME, and runs with a profile of its own.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "public",
  "classroom",
  "hr-stars.webp",
);
/** The diagram's inside on a wide page, CSS pixels, and the pixels drawn to each. */
const SIZE = { width: 780, height: 410, scale: 2 };

const argument = process.argv.indexOf("--site");
const site = (argument > 0 ? process.argv[argument + 1] : "http://localhost:3000").replace(
  /\/$/,
  "",
);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function browserPath() {
  const candidates = [
    process.env.CHROME,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ];
  const found = candidates.find((path) => path && existsSync(path));
  if (!found) throw new Error("No Chrome or Edge found: name one in CHROME.");
  return found;
}

/** The browser, headless, and a way to run code on its page. */
async function launch() {
  const port = 9400 + Math.floor(Math.random() * 400);
  const profile = mkdtempSync(join(tmpdir(), "star-picture-"));
  const proc = spawn(browserPath(), [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    "--disable-extensions",
    "--no-first-run",
    `--user-data-dir=${profile}`,
    `${site}/robots.txt`,
  ]);
  let socket;
  for (let i = 0; i < 100 && !socket; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = targets.find((t) => t.type === "page");
      if (page) socket = new WebSocket(page.webSocketDebuggerUrl);
    } catch {
      await sleep(100);
    }
  }
  if (!socket) throw new Error("The browser didn't open its DevTools port.");
  await new Promise((resolve) => socket.addEventListener("open", resolve));
  const evaluate = (expression) =>
    new Promise((resolve, reject) => {
      socket.addEventListener("message", (event) => {
        const { id, result, error } = JSON.parse(event.data);
        if (id !== 1) return;
        const thrown = error?.message ?? result.exceptionDetails?.exception?.description;
        if (thrown) reject(new Error(thrown));
        else resolve(result.result.value);
      });
      const params = { expression, awaitPromise: true, returnByValue: true };
      socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params }));
    });
  const close = () => {
    socket.close();
    proc.kill();
    // The browser holds its profile a moment after it's killed.
    setTimeout(() => rmSync(profile, { recursive: true, force: true }), 1000);
  };
  return { evaluate, close };
}

const DRAW = `(async () => {
  const hr = "/src/components/apps/hr/";
  const [{ readAllStars }, { placeStars, HOME }, { cpuStars }] = await Promise.all([
    import("/src/components/apps/nearby/allStars.ts"),
    import(hr + "plot.ts"),
    import(hr + "painter.ts"),
  ]);
  const stream = await (await fetch("/apps/hr/stars.arrow")).arrayBuffer();
  const plotted = placeStars(await readAllStars(new Uint8Array(stream)));
  const [width, height] = [${SIZE.width * SIZE.scale}, ${SIZE.height * SIZE.scale}];
  const stars = document.createElement("canvas");
  cpuStars(stars).draw(
    { plotted, mask: new Uint8Array(plotted.count).fill(1), shown: plotted.count, view: HOME, selection: null },
    width, height, ${SIZE.scale},
  );
  const picture = document.createElement("canvas");
  picture.width = width;
  picture.height = height;
  const ctx = picture.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(stars, 0, 0);
  return { stars: plotted.count, data: picture.toDataURL("image/webp", 0.82) };
})()`;

const browser = await launch();
try {
  await sleep(500);
  const { stars, data } = await browser.evaluate(DRAW);
  const bytes = Buffer.from(data.split(",")[1], "base64");
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, bytes);
  console.log(
    `${OUT}: ${stars.toLocaleString("en-US")} stars, ${Math.round(bytes.length / 1024)} KB`,
  );
} finally {
  browser.close();
}
