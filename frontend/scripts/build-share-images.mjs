// Renders the share images in public/share/: the picture a link previews with (Open Graph
// and Twitter cards; lib/share-images.ts says which page shows which). Each app's is its own
// visual, captured from the running site in headless Chrome, with the app's name beside it
// in the site's type. The site's own (`home`, the key `site` in lib/share-images.ts) is the
// home page's hero.
//
//   pnpm dev            (the frontend on http://localhost:3000, and the API)
//   node frontend/scripts/build-share-images.mjs [--site <url>] [--only lookup,sizes]
//
// With --pairs, it draws the size comparisons' own pictures instead, into public/share/compare/:
// every comparison the site's sitemap lists (--pairs all), or those named by their canonical
// keys (--pairs sun-vs-antares,earth-vs-jupiter). Each is the comparison's frame with the pair
// and its sentence ("Antares is about 680 times as wide as the Sun.") beside it, named for
// its key and a hash of those words, and recorded in src/lib/comparison-images.json. A page
// shows its picture only while its own sentence is the same, so draw them from a site with
// production's data (after an ingest that changes a radius, again), and commit both.
//
// Chrome or Edge is found in its usual place, or named by CHROME. It runs with a profile of
// its own, so a browser already open is left alone. The images are 1200 × 630, the size
// Open Graph asks for, drawn at twice that and scaled down.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(FRONTEND, "public", "share");
/** The comparisons' pictures, and the list of them the site reads (lib/share-images.ts). */
const PAIRS_OUT = join(OUT, "compare");
const PAIRS_MANIFEST = join(FRONTEND, "src", "lib", "comparison-images.json");
const WIDTH = 1200;
const HEIGHT = 630;
// An app's frame (components/apps/viewport) is the window less the header (4rem) and the
// strip below it (4.5rem), its bottom border included.
const APP_WINDOW_HEIGHT = HEIGHT + 64 + 72 + 1;

/** The credit for the Gaia sky map, which the neighborhood and the constellations draw. */
const GAIA_SKY = "Milky Way: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO";

/**
 * The shots. `name` is the file, and the key lib/share-images.ts reads it by. An app's shot
 * is its frame as the page draws it, the inspector's place kept but hidden, so the visual is
 * centered where it is on the page and the words take the inspector's column. Anything else
 * drawn wholly in that column (a neighbor's name, a scale bar) is hidden with it. `pan` drags
 * the visual by so many pixels, Shift held, for one that centers on the whole frame rather
 * than beside the inspector; `width` narrows the words where the visual reaches into the
 * column.
 */
const SHOTS = [
  {
    // site.jpg until the hero's heading changed on 2026-12-12: a new name, so previews
    // cached by the old address don't keep the old words.
    name: "home",
    kind: "hero",
    path: "/",
    settle: 6000,
  },
  {
    name: "lookup",
    path: "/stars/rigel",
    settle: 5000,
    title: "Object lookup",
    line: "Any star, exoplanet or galaxy, by name",
  },
  {
    name: "sizes",
    path: "/compare/sun-vs-arcturus",
    settle: 5000,
    title: "Star size comparison",
    line: "Any two stars or planets, to scale",
  },
  {
    name: "neighborhood",
    path: "/apps/neighborhood",
    settle: 9000,
    pan: [190, 0],
    title: "Stellar neighborhood",
    line: "The nearest stars to the Sun, in 3D",
    credit: GAIA_SKY,
  },
  {
    name: "hr",
    path: "/apps/hr",
    settle: 12000,
    width: 360,
    title: "H–R diagram",
    line: "320,000 real stars by color and brightness",
  },
  {
    name: "system",
    path: "/systems/trappist-1",
    settle: 5000,
    title: "System viewer",
    line: "Exoplanet systems on their orbits",
  },
  {
    name: "habitable-zone",
    path: "/apps/habitable-zone",
    settle: 7000,
    title: "Habitable zone chart",
    line: "Every known exoplanet against the zone",
  },
  {
    name: "constellations",
    path: "/constellations/orion",
    settle: 7000,
    title: "Constellations",
    line: "Every star named, a click from its distance",
    credit: GAIA_SKY,
  },
  // The star lists (components/lists/), each on the visual of the app nearest to it.
  {
    name: "nearest-stars",
    path: "/apps/neighborhood",
    settle: 9000,
    pan: [190, 0],
    title: "The nearest stars",
    line: "The 100 stars nearest the Sun, with their distances",
    credit: GAIA_SKY,
  },
  {
    name: "largest-stars",
    path: "/compare/sun-vs-betelgeuse",
    settle: 5000,
    title: "The largest stars",
    line: "Supergiants and hypergiants, beside the Sun",
  },
  {
    name: "brightest-stars",
    path: "/constellations/orion",
    settle: 7000,
    title: "The brightest stars",
    line: "The 100 brightest stars in the sky, by Hipparcos",
    credit: GAIA_SKY,
  },
];

function argument(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : process.argv[at + 1];
}

const site = (argument("site") ?? "http://localhost:3000").replace(/\/$/, "");
const only = argument("only")?.split(",");
const pairs = argument("pairs");
const shots = only ? SHOTS.filter((s) => only.includes(s.name)) : SHOTS;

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The browser, headless, and a session on its page over the DevTools protocol. */
async function launch() {
  const port = 9400 + Math.floor(Math.random() * 400);
  const profile = mkdtempSync(join(tmpdir(), "share-images-"));
  const proc = spawn(browserPath(), [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--hide-scrollbars",
    "--disable-extensions",
    "--no-first-run",
    `--user-data-dir=${profile}`,
    "about:blank",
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

  let id = 0;
  const pending = new Map();
  const errors = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
    if (message.method === "Runtime.exceptionThrown") {
      errors.push(message.params.exceptionDetails.exception?.description ?? "an exception");
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const call = ++id;
      pending.set(call, (message) =>
        message.error ? reject(new Error(message.error.message)) : resolve(message.result),
      );
      socket.send(JSON.stringify({ id: call, method, params }));
    });
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ?? result.exceptionDetails.text,
      );
    }
    return result.result.value;
  };
  const close = () => {
    socket.close();
    proc.kill();
    // The browser holds its profile a moment after it's killed.
    setTimeout(() => rmSync(profile, { recursive: true, force: true }), 1000);
  };
  return { send, evaluate, errors, close };
}

/** Page code that hides what hangs off the body outside the page: the dev tools' button. */
const TIDY = `for (const el of document.querySelectorAll("body > div")) {
  el.style.setProperty("display", "none", "important");
}`;

/** Page code that makes an element styled from a CSS text, with text if given. */
const MAKE = `const make = (css, text) => {
  const el = document.createElement("div");
  el.style.cssText = css;
  if (text !== undefined) el.textContent = text;
  return el;
};`;

/**
 * Lays the words over an app's frame: the wordmark (the header's own, cloned) at the top of
 * the inspector's column, and the app's name and line at its foot, over a fall of the
 * night's color from the left. The inspector stays in the layout, hidden, and so does the
 * app's own credit where the shot gives one, since it is written larger here.
 */
function appOverlay({ title, line, credit, width = 460, titleSize = 50 }) {
  return `(async () => {
    await document.fonts.ready;
    ${TIDY}
    ${MAKE}
    const panel = document.querySelector('[aria-label="Search and details"]');
    const frame = panel.closest("div.relative.overflow-hidden");
    panel.style.visibility = "hidden";
    const column = panel.getBoundingClientRect().right + 8;
    for (const el of frame.querySelectorAll("*")) {
      const box = el.getBoundingClientRect();
      if (box.width > 0 && box.right <= column) el.style.visibility = "hidden";
    }
    ${
      credit
        ? `for (const el of frame.querySelectorAll("*")) {
      if (el.children.length === 0 && el.textContent.includes("ESA/Gaia/DPAC")) {
        el.style.visibility = "hidden";
      }
    }`
        : ""
    }
    const layer = make("position:absolute;inset:0;z-index:50;pointer-events:none;" +
      "background:linear-gradient(to right, rgb(5 6 12 / 0.94) 0px, rgb(5 6 12 / 0.82) 300px," +
      " rgb(5 6 12 / 0) 560px)");

    const mark = document.querySelector("header .font-brand").cloneNode(true);
    mark.style.cssText = "position:absolute;top:46px;left:52px;font-size:26px";
    layer.append(mark);

    const words = make("position:absolute;left:52px;bottom:56px;width:${width}px;display:flex;" +
      "flex-direction:column;gap:16px;color:white");
    words.append(
      make("font-family:var(--font-display);font-weight:900;font-stretch:125%;" +
        "text-transform:uppercase;font-size:${titleSize}px;line-height:0.98;text-wrap:balance",
        ${JSON.stringify(title)}),
      make("font-family:var(--font-sans);font-size:26px;line-height:1.25;" +
        "color:rgb(255 255 255 / 0.8);text-wrap:balance", ${JSON.stringify(line)}),
    );
    layer.append(words);
    ${
      credit
        ? `layer.append(make("position:absolute;right:20px;bottom:14px;font-family:var(--font-sans);" +
      "font-size:13px;color:rgb(255 255 255 / 0.6)", ${JSON.stringify(credit)}));`
        : ""
    }
    frame.append(layer);
    const box = frame.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height - 1 };
  })()`;
}

/**
 * The home page's hero as the site's image: the wordmark, the title and the black hole,
 * without the header, the paragraph and the button.
 */
const HERO = `(async () => {
  await document.fonts.ready;
  ${TIDY}
  document.querySelector("header").style.visibility = "hidden";
  const hero = document.querySelector("main section");
  for (const el of hero.querySelectorAll(":scope > div > p, :scope > div > a")) el.remove();
  const box = hero.getBoundingClientRect();
  return { x: 0, y: 0, width: box.width, height: ${HEIGHT} };
})()`;

/**
 * Drags the visual by [dx, dy] from the frame's middle with Shift held (a pan in the 3D
 * maps), then leaves the pointer over the header, so nothing is hovered.
 */
async function pan(browser, [dx, dy]) {
  const x = WIDTH / 2;
  const y = 64 + HEIGHT / 2;
  const mouse = (type, at, extra = {}) =>
    browser.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], modifiers: 8, ...extra });
  const held = { button: "left", buttons: 1 };
  await mouse("mouseMoved", [x, y]);
  await mouse("mousePressed", [x, y], { ...held, clickCount: 1 });
  for (let i = 1; i <= 20; i++) {
    await mouse("mouseMoved", [x + (dx * i) / 20, y + (dy * i) / 20], held);
    await sleep(16);
  }
  await mouse("mouseReleased", [x + dx, y + dy], { ...held, clickCount: 1 });
  await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 8, y: 8 });
}

/** Opens a page in an app's window, and waits for it to draw. */
async function open(browser, path, settle) {
  await browser.send("Emulation.setDeviceMetricsOverride", {
    width: WIDTH,
    height: APP_WINDOW_HEIGHT,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await browser.send("Page.navigate", { url: `${site}${path}` });
  await sleep(settle);
}

/** A shot of the clip, at the image's size: the page is drawn at twice it. */
async function capture(browser, clip) {
  if (Math.round(clip.width) !== WIDTH || Math.round(clip.height) !== HEIGHT) {
    throw new Error(`The picture is ${clip.width} × ${clip.height}`);
  }
  await sleep(500);
  const { data } = await browser.send("Page.captureScreenshot", {
    format: "jpeg",
    quality: 86,
    clip: { ...clip, scale: 0.5 },
  });
  return Buffer.from(data, "base64");
}

/** The canonical keys of the comparisons to draw: those named, or every one in the sitemap. */
async function pairKeys() {
  if (pairs !== "all")
    return pairs
      .split(",")
      .map((key) => key.trim())
      .filter(Boolean);
  const xml = await (await fetch(`${site}/sitemap.xml`)).text();
  const keys = [...xml.matchAll(/<loc>[^<]*\/compare\/([^<?#/]+)<\/loc>/g)].map((m) => m[1]);
  return [...new Set(keys)];
}

/** Page code that reads the pair's title and sentence, which the article carries. */
const PAIR_WORDS = `(() => {
  const el = document.querySelector("[data-share-sentence]");
  return el ? {
    path: location.pathname,
    title: el.getAttribute("data-share-title"),
    sentence: el.getAttribute("data-share-sentence"),
  } : null;
})()`;

/** The comparisons' pictures, each recorded in the manifest as it's written. */
async function drawPairs(browser) {
  mkdirSync(PAIRS_OUT, { recursive: true });
  const manifest = existsSync(PAIRS_MANIFEST)
    ? JSON.parse(readFileSync(PAIRS_MANIFEST, "utf8"))
    : {};
  const save = () => {
    const sorted = Object.fromEntries(
      Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)),
    );
    writeFileSync(PAIRS_MANIFEST, `${JSON.stringify(sorted, null, 2)}\n`);
  };
  const keys = await pairKeys();
  console.log(`${keys.length} comparisons`);
  for (const key of keys) {
    await open(browser, `/compare/${key}`, 5000);
    const words = await browser.evaluate(PAIR_WORDS);
    if (!words) {
      console.warn(`${key}: skipped, the page draws no pair`);
      continue;
    }
    if (words.path !== `/compare/${key}`) {
      console.warn(`${key}: skipped, the page moved to ${words.path}`);
      continue;
    }
    const { title, sentence } = words;
    const titleSize = title.length > 24 ? 38 : title.length > 16 ? 44 : 50;
    const clip = await browser.evaluate(appOverlay({ title, line: sentence, titleSize }));
    const bytes = await capture(browser, clip);
    const hash = createHash("sha1").update(`${title}\n${sentence}`).digest("hex").slice(0, 8);
    const src = `/share/compare/${key}-${hash}.jpg`;
    const before = manifest[key]?.src;
    if (before && before !== src) rmSync(join(FRONTEND, "public", before), { force: true });
    writeFileSync(join(FRONTEND, "public", src), bytes);
    manifest[key] = { src, title, sentence };
    save();
    console.log(`${key}: ${src} (${Math.round(bytes.length / 1024)} KB) ${sentence}`);
  }
}

const browser = await launch();
try {
  await browser.send("Page.enable");
  await browser.send("Runtime.enable");
  mkdirSync(OUT, { recursive: true });

  if (pairs) await drawPairs(browser);

  for (const shot of pairs ? [] : shots) {
    const hero = shot.kind === "hero";
    await browser.send("Emulation.setDeviceMetricsOverride", {
      width: WIDTH,
      height: hero ? HEIGHT : APP_WINDOW_HEIGHT,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await browser.send("Page.navigate", { url: `${site}${shot.path}` });
    await sleep(shot.settle);
    if (shot.pan) {
      await pan(browser, shot.pan);
      await sleep(1500);
    }
    const clip = await browser.evaluate(hero ? HERO : appOverlay(shot));
    if (Math.round(clip.width) !== WIDTH || Math.round(clip.height) !== HEIGHT) {
      throw new Error(`${shot.name}: the picture is ${clip.width} × ${clip.height}`);
    }
    await sleep(500);
    const { data } = await browser.send("Page.captureScreenshot", {
      format: "jpeg",
      quality: 86,
      clip: { ...clip, scale: 0.5 },
    });
    const bytes = Buffer.from(data, "base64");
    const file = join(OUT, `${shot.name}.jpg`);
    writeFileSync(file, bytes);
    console.log(`${shot.name}: ${file} (${Math.round(bytes.length / 1024)} KB)`);
  }
  if (browser.errors.length > 0) console.warn("The pages threw:", browser.errors.slice(0, 5));
} finally {
  browser.close();
}
