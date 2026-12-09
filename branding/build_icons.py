#!/usr/bin/env python3
"""Build every app icon of "The Blind Leading the Blind" from branding/logo.svg.

logo.svg is the original logo (original-logo.png) vectorised: one black path, tight viewBox.
Needs: rsvg-convert, ImageMagick (`magick`). Run from anywhere:

    python3 branding/build_icons.py
"""
import os
import re
import struct
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(ROOT, "branding")
RES = os.path.join(ROOT, "resources")
MEDIA = os.path.join(ROOT, "src/vs/workbench/browser/media")
LETTER = os.path.join(ROOT, "src/vs/workbench/browser/parts/editor/media")

TILE_BG = "#e9e8e3"
INK = "#111111"

logo = open(os.path.join(B, "logo.svg")).read()
PATH_D = re.search(r' d="([^"]+)"', logo).group(1)
VB = [float(v) for v in re.search(r'viewBox="([^"]+)"', logo).group(1).split()]
LX, LY, LW, LH = VB


def figure(x, y, w, fill=INK, extra=""):
    """The logo path placed so its box starts at (x, y) and is w wide."""
    s = w / LW
    return (f'<path transform="translate({x:.2f} {y:.2f}) scale({s:.5f}) translate({-LX:.2f} {-LY:.2f})" '
            f'fill="{fill}" fill-rule="evenodd" {extra}d="{PATH_D}"/>')


def centered(size, frac, fill=INK, dy=0.0):
    w = size * frac
    h = w * LH / LW
    return figure((size - w) / 2, (size - h) / 2 + dy * size, w, fill)


def tile_svg(size=1024, frac=0.84):
    r = size * 0.2237  # macOS-like squircle radius
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">'
            f'<rect width="{size}" height="{size}" rx="{r:.1f}" fill="{TILE_BG}"/>'
            f'{centered(size, frac)}</svg>')


def mac_svg(size=1024):
    """macOS Big Sur grid: 824px body inside a 1024 canvas, soft shadow."""
    pad, body = 100, 824
    r = body * 0.2237
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">'
            '<defs><filter id="s" x="-10%" y="-10%" width="120%" height="130%">'
            '<feDropShadow dx="0" dy="10" stdDeviation="12" flood-opacity="0.3"/></filter></defs>'
            f'<rect x="{pad}" y="{pad}" width="{body}" height="{body}" rx="{r:.1f}" fill="{TILE_BG}" filter="url(#s)"/>'
            f'{figure(pad + body * 0.08, pad + (body - body * 0.84 * LH / LW) / 2, body * 0.84)}</svg>')


def plain_svg(size, frac, bg=None):
    b = f'<rect width="{size}" height="{size}" fill="{bg}"/>' if bg else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">'
            f'{b}{centered(size, frac)}</svg>')


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, "w").write(text)


def render(svg_text, out, w, h=None, bg=None):
    with tempfile.NamedTemporaryFile("w", suffix=".svg", delete=False) as f:
        f.write(svg_text)
    cmd = ["rsvg-convert", "-w", str(w), "-h", str(h or w), f.name, "-o", out]
    if bg:
        cmd[1:1] = ["-b", bg]
    subprocess.run(cmd, check=True)
    os.unlink(f.name)


def magick(*args):
    subprocess.run(["magick", *args], check=True)


def icns(out, pngs):
    """Write an .icns from {type: png_path} (ic07=128, ic08=256, ic09=512, ic10=1024)."""
    chunks = b""
    for t, p in pngs.items():
        data = open(p, "rb").read()
        chunks += t.encode() + struct.pack(">I", len(data) + 8) + data
    open(out, "wb").write(b"icns" + struct.pack(">I", len(chunks) + 8) + chunks)


def main():
    tmp = tempfile.mkdtemp()
    tile = tile_svg()
    write(os.path.join(B, "icon.svg"), tile)
    write(os.path.join(B, "icon-macos.svg"), mac_svg())

    # Linux + server (PWA)
    render(tile, os.path.join(RES, "linux/code.png"), 1024)
    magick(os.path.join(RES, "linux/code.png"), "-resize", "64x64", os.path.join(RES, "linux/rpm/code.xpm"))
    render(tile, os.path.join(RES, "server/code-192.png"), 192)
    render(tile, os.path.join(RES, "server/code-512.png"), 512)

    # .ico (Windows app + web favicon)
    sizes = {}
    for s in (16, 24, 32, 48, 64, 128, 256):
        p = os.path.join(tmp, f"t{s}.png")
        render(tile_svg(frac=0.96) if s <= 32 else tile, p, s)  # small sizes: fill the tile
        sizes[s] = p
    magick(*[sizes[s] for s in (16, 24, 32, 48, 64, 128, 256)], os.path.join(RES, "win32/code.ico"))
    magick(*[sizes[s] for s in (16, 24, 32, 48, 64)], os.path.join(RES, "server/favicon.ico"))

    # Windows start-menu tiles (transparent, logo only)
    render(plain_svg(70, 0.86), os.path.join(RES, "win32/code_70x70.png"), 70)
    render(plain_svg(150, 0.8), os.path.join(RES, "win32/code_150x150.png"), 150)

    # Inno Setup wizard bitmaps (24-bit BMP, white background)
    for name in sorted(os.listdir(os.path.join(RES, "win32"))):
        m = re.match(r"inno-(big|small)-\d+\.bmp$", name)
        if not m:
            continue
        out = os.path.join(RES, "win32", name)
        w, h = map(int, subprocess.run(["magick", "identify", "-format", "%w %h", out],
                                       check=True, capture_output=True, text=True).stdout.split())
        side = min(w, h)
        if m.group(1) == "big":
            svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
                   f'<rect width="{w}" height="{h}" fill="#ffffff"/>'
                   f'{figure(w * 0.08, (h - w * 0.84 * LH / LW) / 2, w * 0.84)}</svg>')
        else:
            svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
                   f'<rect width="{w}" height="{h}" fill="#ffffff"/>'
                   f'{figure((w - side * 0.92) / 2, (h - side * 0.92 * LH / LW) / 2, side * 0.92)}</svg>')
        p = os.path.join(tmp, "inno.png")
        render(svg, p, w, h)
        magick(p, "-background", "white", "-alpha", "remove", "-type", "TrueColor", f"BMP3:{out}")

    # macOS app icon
    mac = mac_svg()
    pngs = {}
    for t, s in (("ic07", 128), ("ic08", 256), ("ic09", 512), ("ic10", 1024)):
        p = os.path.join(tmp, f"m{s}.png")
        render(mac, p, s)
        pngs[t] = p
    icns(os.path.join(RES, "darwin/code.icns"), pngs)

    # In-app: title bar / welcome / banner icon
    write(os.path.join(MEDIA, "code-icon.svg"), tile)

    # Empty-editor watermark ("letterpress"), square canvas like upstream
    def letter(fill, opacity=None):
        op = f' opacity="{opacity}"' if opacity else ""
        return (f'<svg width="260" height="260" viewBox="0 0 260 260"{op} xmlns="http://www.w3.org/2000/svg">'
                f'{centered(260, 1.0, fill)}</svg>')
    write(os.path.join(LETTER, "letterpress-light.svg"), letter("#000000", 0.1))
    write(os.path.join(LETTER, "letterpress-dark.svg"), letter("#000000", 0.3))
    write(os.path.join(LETTER, "letterpress-hcLight.svg"), letter("#D9D9D9"))
    write(os.path.join(LETTER, "letterpress-hcDark.svg"), letter("#3C3C3C"))
    print("done")


if __name__ == "__main__":
    main()
