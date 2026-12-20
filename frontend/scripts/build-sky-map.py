# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11", "numpy>=2"]
# ///
"""Builds the real sky behind the Milky Way map from Gaia's all-sky map.

The source is ESA's "The colour of the sky from Gaia's Early Data Release 3 - equirectangular
projection" (3 December 2020), 16000 x 8000 pixels, in galactic coordinates: l = 0 in the
middle, l growing to the left, b = +90 at the top. Download it (236 MB) from

    https://sci.esa.int/web/gaia/-/the-colour-of-the-sky-from-gaia-s-early-data-release-3-equirectangular-projection

and run, from the repo root:

    uv run frontend/scripts/build-sky-map.py <path to Gaia_EDR3_flux_cartesian_16k.png>

Credit: ESA/Gaia/DPAC; CC BY-SA 3.0 IGO. Acknowledgement: A. Moitinho. The files this writes
are an adaptation of it, so they are under the same license (CREDITS.txt beside them).

The map is split the way JPEG splits color: luma at 8192 x 4096 (about 23 pixels a degree,
in eight 2048 x 2048 tiles, so no browser decodes one huge image at once), and chroma at a
quarter of that each way. The browser keeps luma in one 8-bit channel, so the whole sky
costs about 40 MB of GPU memory, not the 128 MB a full-color texture would.
"""

import hashlib
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend" / "public" / "sky" / "gaia-edr3"
SOURCE_SHA256 = "10a372d392e9493f6333b7f782e6a973742b71a8da8adc926e0129807462b7e9"
SOURCE_SIZE = (16000, 8000)

# Luma: the texture's size, and its tiles (renderer.ts has the same numbers).
WIDTH, HEIGHT = 8192, 4096
TILE = 2048
# Chroma, a quarter of luma's resolution each way.
CHROMA = (2048, 1024)
LUMA_QUALITY = 74
CHROMA_QUALITY = 90

CREDITS = """\
The sky behind the Milky Way map and the constellations, from:

  The colour of the sky from Gaia's Early Data Release 3 - equirectangular projection
  ESA/Gaia/DPAC; CC BY-SA 3.0 IGO. Acknowledgement: A. Moitinho.
  https://sci.esa.int/web/gaia/-/the-colour-of-the-sky-from-gaia-s-early-data-release-3-equirectangular-projection

These files adapt it: resampled to 8192 x 4096, luma median-filtered (3 x 3), and split into luma tiles (y-<row>-<column>.jpg)
and chroma (chroma.jpg, Cb and Cr in red and green) by frontend/scripts/build-sky-map.py.
They are licensed under the same license, CC BY-SA 3.0 IGO:
https://creativecommons.org/licenses/by-sa/3.0/igo/
"""


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def main(source: Path) -> None:
    found = sha256(source)
    if found != SOURCE_SHA256:
        sys.exit(f"{source} is not the expected file (SHA-256 {found}, expected {SOURCE_SHA256})")

    Image.MAX_IMAGE_PIXELS = SOURCE_SIZE[0] * SOURCE_SIZE[1]
    with Image.open(source) as image:
        if image.size != SOURCE_SIZE:
            sys.exit(f"Expected {SOURCE_SIZE}, found {image.size}")
        sky = image.convert("RGB").resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)

    # Full-range BT.601, the JPEG convention, as the shader inverts it.
    y, cb, cr = sky.convert("YCbCr").split()
    # Away from the plane, each pixel holds a few faint stars, and their count's noise reads
    # as static on screen. A 3 x 3 median smooths it into haze, keeps the edges of dust lanes
    # and the brighter stars, and halves the files.
    y = y.filter(ImageFilter.MedianFilter(3))
    OUT.mkdir(parents=True, exist_ok=True)
    for row in range(HEIGHT // TILE):
        for column in range(WIDTH // TILE):
            box = (column * TILE, row * TILE, (column + 1) * TILE, (row + 1) * TILE)
            path = OUT / f"y-{row}-{column}.jpg"
            y.crop(box).save(path, quality=LUMA_QUALITY, optimize=True, progressive=True)
            print(f"{path.name}: {path.stat().st_size / 1e6:.2f} MB")

    # Chroma averaged down (box filter), so no ringing around bright stars tints the sky.
    small = [c.resize(CHROMA, Image.Resampling.BOX) for c in (cb, cr)]
    neutral = Image.fromarray(np.full((CHROMA[1], CHROMA[0]), 128, dtype=np.uint8))
    path = OUT / "chroma.jpg"
    # 4:4:4, so the encoder doesn't halve the chroma's resolution again.
    Image.merge("RGB", (*small, neutral)).save(
        path, quality=CHROMA_QUALITY, subsampling=0, optimize=True, progressive=True
    )
    print(f"{path.name}: {path.stat().st_size / 1e6:.2f} MB")

    (OUT / "CREDITS.txt").write_text(CREDITS, encoding="utf-8")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
