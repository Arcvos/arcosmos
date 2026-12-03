# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11", "numpy>=2"]
# ///
"""Builds the global maps the size comparison wraps the Sun's planets in, from NASA's own.

Each is a simple cylindrical (equirectangular) map of the whole planet, north up, longitude
growing to the right, made by NASA or from NASA mission data and free to use with credit:

- Mercury: MESSENGER's "A Global View from Orbit" (PIA15063, 2011), 2.5 km a pixel, from
  the MDIS camera's monochrome images. Credit: NASA/Johns Hopkins University Applied
  Physics Laboratory/Carnegie Institution of Washington.
- Earth: "Blue Marble" (NASA Scientific Visualization Studio 2915), the true-color MODIS
  mosaic of land, ocean and sea ice; the 2048-wide file has no clouds. Credit: NASA Goddard
  Space Flight Center.
- Mars: NASA's 3D Resources texture of Mars, "from Viking images processed at the USGS".
  Credit: NASA/JPL-Caltech.
- Jupiter: "Cassini's Best Maps of Jupiter (Cylindrical Map)" (PIA07782, 2006), from 750 nm
  and 451 nm images whose colors are "close to those the human eye would see". Credit:
  NASA/JPL/Space Science Institute.

No NASA global map of Venus's clouds, Saturn, Uranus or Neptune exists in visible light
(NASA's 3D textures of Saturn and Neptune are marked fictional, and of Venus show Magellan's
radar of the ground), so those stay drawn.

Run from the repo root, with a directory to keep the downloads in (created if missing):

    uv run frontend/scripts/build-planet-maps.py <download directory>

Each source is downloaded once, its SHA-256 written to CREDITS.txt, and resized to at most
2048 x 1024 as a JPEG in frontend/public/planets/; a smaller source (Mars, 1440 x 720) is
kept at its size, as enlarging it adds no detail. Pixels with no data near a pole (pure
black: a wedge by Mercury's north pole that the mosaic has no daylight image of, and crater
floors in permanent shadow) are filled with the mean of the rest of their row, so the globe
shows no hole; CREDITS.txt counts them.
"""

import hashlib
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend" / "public" / "planets"
MAX_SIZE = (2048, 1024)
QUALITY = 88
# Rows this close to a pole, as a share of the height, may have black pixels with no data.
POLAR_ROWS = 0.06
# Darker than this in every channel is no data: no planet surface is black.
NO_DATA = 6


def fill_polar_gaps(image: Image.Image) -> tuple[Image.Image, int]:
    """Each black pixel near a pole, filled with the mean of the other pixels in its row."""
    pixels = np.asarray(image.convert("RGB")).astype(np.float32)
    height = pixels.shape[0]
    rows = int(height * POLAR_ROWS)
    filled = 0
    for y in [*range(rows), *range(height - rows, height)]:
        empty = pixels[y].max(axis=1) < NO_DATA
        if empty.any() and not empty.all():
            pixels[y][empty] = pixels[y][~empty].mean(axis=0)
            filled += int(empty.sum())
    return Image.fromarray(pixels.round().astype(np.uint8)), filled

MAPS = {
    "mercury": {
        "url": "https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia15/pia15063/PIA15063.jpg",
        "page": "https://science.nasa.gov/photojournal/a-global-view-from-orbit/",
        "title": "A Global View from Orbit (PIA15063), MESSENGER MDIS",
        "credit": "NASA/Johns Hopkins University Applied Physics Laboratory/Carnegie Institution of Washington",
    },
    "earth": {
        "url": "https://svs.gsfc.nasa.gov/vis/a000000/a002900/a002915/bluemarble-2048.png",
        "page": "https://svs.gsfc.nasa.gov/2915",
        "title": "Blue Marble - A Seamless Image Mosaic of the Earth (SVS 2915), MODIS",
        "credit": "NASA Goddard Space Flight Center Scientific Visualization Studio",
    },
    "mars": {
        "url": "https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/image/mars/Mars.jpg",
        "page": "https://science.nasa.gov/3d-resources/mars",
        "title": "NASA 3D Resources: Mars, from Viking images processed at the USGS",
        "credit": "NASA/Jet Propulsion Laboratory & Caltech",
    },
    "jupiter": {
        "url": "https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia07/pia07782/PIA07782.jpg",
        "page": "https://science.nasa.gov/photojournal/cassinis-best-maps-of-jupiter-cylindrical-map/",
        "title": "Cassini's Best Maps of Jupiter (Cylindrical Map) (PIA07782)",
        "credit": "NASA/JPL/Space Science Institute",
    },
}


def download(url: str, path: Path) -> None:
    request = urllib.request.Request(url, headers={"User-Agent": "arcosmos-build"})
    with urllib.request.urlopen(request, timeout=120) as response:
        path.write_bytes(response.read())


def main(downloads: Path) -> None:
    downloads.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    credits = [
        "Global maps of the Sun's planets for the size comparison, built by",
        "frontend/scripts/build-planet-maps.py, each resized to at most 2048 x 1024 from:",
        "",
    ]
    for name, spec in MAPS.items():
        source = downloads / f"{name}{Path(spec['url']).suffix}"
        if not source.exists():
            print(f"downloading {spec['url']}")
            download(spec["url"], source)
        digest = hashlib.sha256(source.read_bytes()).hexdigest()
        with Image.open(source) as image:
            width, height = image.size
            if abs(width / height - 2) > 0.01:
                raise SystemExit(f"{name}: {width} x {height} isn't a 2:1 global map")
            size = (min(width, MAX_SIZE[0]), min(width, MAX_SIZE[0]) // 2)
            image, filled = fill_polar_gaps(image)
            image.resize(size, Image.Resampling.LANCZOS).save(
                OUT / f"{name}.jpg", quality=QUALITY, optimize=True, progressive=True)
        kb = (OUT / f"{name}.jpg").stat().st_size / 1024
        print(f"{name}: {width} x {height} -> {size[0]} x {size[1]}, {kb:.0f} KB, "
              f"{filled} polar pixels filled")
        credits += [
            f"{name}.jpg ({size[0]} x {size[1]}): {spec['title']}",
            f"  Credit: {spec['credit']}",
            f"  {spec['page']}",
            f"  Source {spec['url']} ({width} x {height}, SHA-256 {digest})",
            *([f"  {filled} pixels with no data near a pole filled with their row's mean"]
              if filled else []),
            "",
        ]
    credits.append("NASA images are free to use with credit: "
                   "https://www.nasa.gov/nasa-brand-center/images-and-media/")
    (OUT / "CREDITS.txt").write_text("\n".join(credits) + "\n", encoding="utf-8")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: uv run frontend/scripts/build-planet-maps.py <download directory>")
    main(Path(sys.argv[1]))
