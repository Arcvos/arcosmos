# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11"]
# ///
"""Renders the favicons in public/ from the logo master, brand/arcosmos-logo.png.

Run it from the repo root after changing the logo:

    uv run frontend/scripts/render-favicons.py

The logo is wider than it is tall and its glow runs off the edges of the image, so the
mark is centered on a black square and the image's edges are faded into it. Tab icons get
rounded, transparent corners; the Apple touch icon stays a full square because iOS rounds
it itself.
"""

from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "brand" / "arcosmos-logo.png"
PUBLIC = ROOT / "frontend" / "public"

# Bounding box of the mark (the A and its ring) in the master, in source pixels.
MARK = (91, 48, 1509, 960)
# Space around the mark, as a fraction of its width.
MARGIN = 0.04
# How far the master's own edges fade into the black square.
FEATHER = 48
# Corner radius of the tab icons, as a fraction of their size.
CORNER = 0.18


def square_master() -> Image.Image:
    logo = Image.open(SOURCE).convert("RGB")

    # Fade the master's edges to black so its glow doesn't end in a hard seam.
    fade = Image.new("L", logo.size, 0)
    ImageDraw.Draw(fade).rectangle(
        (FEATHER, FEATHER, logo.width - FEATHER, logo.height - FEATHER), fill=255
    )
    fade = fade.filter(ImageFilter.GaussianBlur(FEATHER / 2))
    logo = ImageChops.multiply(logo, Image.merge("RGB", (fade, fade, fade)))

    left, top, right, bottom = MARK
    side = round((right - left) * (1 + 2 * MARGIN))
    cx, cy = (left + right) / 2, (top + bottom) / 2
    square = Image.new("RGB", (side, side), (0, 0, 0))
    square.paste(logo, (round(side / 2 - cx), round(side / 2 - cy)))
    return square


def rounded(icon: Image.Image) -> Image.Image:
    # Draw the mask at 4x and scale it down for smooth corners.
    scale = 4
    size = icon.width * scale
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, size - 1, size - 1), radius=round(size * CORNER), fill=255
    )
    out = icon.convert("RGBA")
    out.putalpha(mask.resize(icon.size, Image.Resampling.LANCZOS))
    return out


def render(master: Image.Image, size: int) -> Image.Image:
    icon = master.resize((size, size), Image.Resampling.LANCZOS)
    # Tab-sized icons come out soft; a light unsharp mask keeps the A's edges legible.
    if size <= 48:
        icon = icon.filter(ImageFilter.UnsharpMask(radius=1, percent=80, threshold=0))
    return icon


def main() -> None:
    master = square_master()
    PUBLIC.mkdir(parents=True, exist_ok=True)

    # favicon.ico carries the small sizes browsers use for tabs and bookmarks.
    ico_sizes = [16, 32, 48]
    largest = rounded(render(master, ico_sizes[-1]))
    largest.save(
        PUBLIC / "favicon.ico",
        sizes=[(s, s) for s in ico_sizes],
        append_images=[rounded(render(master, s)) for s in ico_sizes[:-1]],
    )
    rounded(render(master, 192)).save(PUBLIC / "favicon-192.png", optimize=True)
    render(master, 180).save(PUBLIC / "apple-touch-icon.png", optimize=True)

    for name in ("favicon.ico", "favicon-192.png", "apple-touch-icon.png"):
        path = PUBLIC / name
        print(f"{path.relative_to(ROOT)}  {path.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
