#!/usr/bin/env python3
"""Generate Devoir's PWA icons — the italic 'd' of the wordmark, rose on paper.

Family lesson (Marginalia): textbbox lies about ink extent, so we measure the
real inked pixels and center on those, not on the reported box. Run from app/:
    python3 tool/make_icons.py
"""
from PIL import Image, ImageDraw, ImageFont

PAPER = (246, 239, 228)   # #F6EFE4 — the app's letter-paper bg
ROSE = (168, 87, 81)      # #A85751 — the wordmark rose
FONT = "/System/Library/Fonts/Supplemental/Georgia Bold Italic.ttf"
OUT = "public/icons"
GLYPH = "d"


def ink_bbox(size, font):
    """Where the glyph actually inks, measured on a scratch canvas."""
    scratch = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(scratch)
    d.text((size // 2, size // 2), GLYPH, font=font, fill=255, anchor="mm")
    return scratch.getbbox()  # (l, t, r, b) of non-zero pixels


def render(size, pad_frac, apple=False):
    # pad_frac = fraction of the canvas reserved as margin around the glyph.
    # Maskable icons need a fat margin so the platform's circle crop can't
    # clip the letter; the plain icon sits tighter.
    target = size * (1 - 2 * pad_frac)
    # Binary-search a font size whose inked height ≈ target.
    lo, hi, chosen = 8, size * 2, size
    for _ in range(24):
        mid = (lo + hi) // 2
        font = ImageFont.truetype(FONT, mid)
        bb = ink_bbox(size, font)
        h = bb[3] - bb[1]
        if h > target:
            hi = mid
        else:
            chosen = mid
            lo = mid + 1
    font = ImageFont.truetype(FONT, chosen)

    img = Image.new("RGB", (size, size), PAPER)
    draw = ImageDraw.Draw(img)
    # Draw once to find the real ink center, then re-place so it's centered.
    bb = ink_bbox(size, font)
    ink_cx = (bb[0] + bb[2]) / 2
    ink_cy = (bb[1] + bb[3]) / 2
    dx = size / 2 - ink_cx
    dy = size / 2 - ink_cy
    draw.text((size // 2 + dx, size // 2 + dy), GLYPH, font=font, fill=ROSE, anchor="mm")
    return img


def main():
    import os
    os.makedirs(OUT, exist_ok=True)
    render(192, 0.20).save(f"{OUT}/icon-192.png")
    render(512, 0.20).save(f"{OUT}/icon-512.png")
    render(512, 0.30).save(f"{OUT}/icon-512-maskable.png")  # fat safe-zone margin
    render(180, 0.18).save(f"{OUT}/apple-touch-icon.png")   # iOS adds its own rounding
    print("wrote icon-192, icon-512, icon-512-maskable, apple-touch-icon")


if __name__ == "__main__":
    main()
