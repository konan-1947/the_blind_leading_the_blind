#!/usr/bin/env python3
"""Build the icon fonts of "The Blind Leading the Blind" from branding/icons/svg/*.svg.

Takes the original codicon fonts and replaces only the glyphs that have an SVG file. Code points,
advance widths and all other glyphs stay as they are. Needs fonttools and skia-pathops, see README.md:

    python3 branding/icons/build_font.py
"""
import argparse
import logging
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import pathops
from fontTools.misc.transform import Transform
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path.parser import parse_path
from fontTools.svgLib.path.shapes import PathBuilder
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
COMMON = ROOT / "src/vs/base/common"
CHAT = ROOT / "ai-cli-ui/assets/codicons"

GRID = 24  # the viewBox of the SVG files
BOX = 18 / 16  # the grid on a 16px icon is 18px: its empty border falls outside, the ink is as large as before
CHEVRON_BOX = 15 / 16
FINE = 64  # stroke on an enlarged path, Skia's curves are too coarse at font size

SHAPES = {"path", "circle", "rect", "line", "polyline"}
STYLE = {"fill": "none", "stroke": "none", "stroke-width": "1", "stroke-linecap": "butt", "stroke-linejoin": "miter"}
GEOMETRY = {"d", "cx", "cy", "r", "x", "y", "width", "height", "rx", "ry", "x1", "y1", "x2", "y2", "points"}
CAPS = {"butt": pathops.LineCap.BUTT_CAP, "round": pathops.LineCap.ROUND_CAP, "square": pathops.LineCap.SQUARE_CAP}
JOINS = {"miter": pathops.LineJoin.MITER_JOIN, "round": pathops.LineJoin.ROUND_JOIN, "bevel": pathops.LineJoin.BEVEL_JOIN}


def fail(message):
    sys.exit(f"build_font: {message}")


# --- names

def workbench_names():
    """Name -> code point, from the tables the workbench itself uses."""
    names = {n: int(c, 16) for n, c in
             re.findall(r"register\('([^']+)', (0x[0-9a-f]+)\)", (COMMON / "codiconsLibrary.ts").read_text())}
    for name, target in re.findall(r"register\('([^']+)', '([^']+)'\)", (COMMON / "codicons.ts").read_text()):
        names[name] = names[target]
    return names


def chat_names():
    css = (CHAT / "codicon.css").read_text()
    return {n: int(c, 16) for n, c in re.findall(r'\.codicon-([\w-]+):before\s*\{\s*content:\s*"\\([0-9a-f]+)"', css)}


def by_code_point(drawings, names, main_names):
    """Code point -> file name. Two files for one code point must hold the same drawing.

    The chat font puts some names on another icon's code point (git-branch on source-control). There the name
    that has this code point in the workbench too decides.
    """
    result = {}
    ranked = sorted((n for n in drawings if n in names), key=lambda n: (main_names.get(n) != names[n], n))
    for name in ranked:
        other = result.setdefault(names[name], name)
        if drawings[other] != drawings[name]:
            if main_names.get(name) != names[name] and main_names.get(other) == names[name]:
                print(f"  {name}: shares its code point with {other} in this font, {other}.svg is used")
            else:
                fail(f"{other}.svg and {name}.svg are the same code point U+{names[name]:04X} but differ: keep one")
    return result


# --- drawings

def read_svg(path):
    """The drawing as a list of (path data, style), so that equal drawings compare equal."""
    try:
        svg = ET.parse(path).getroot()
    except ET.ParseError as error:
        fail(f"{path.name}: {error}")
    if svg.get("viewBox", "").split() != ["0", "0", str(GRID), str(GRID)]:
        fail(f"{path.name}: viewBox must be 0 0 {GRID} {GRID}")
    parts = []

    def walk(element, style):
        tag = element.tag.rpartition("}")[2]
        if element is not svg and tag not in SHAPES | {"g"}:
            fail(f"{path.name}: <{tag}> is not supported")
        ignored = {"viewBox", "width", "height"} if element is svg else set()
        unknown = set(element.keys()) - set(STYLE) - ignored - (GEOMETRY if tag in SHAPES else set())
        if unknown:
            fail(f"{path.name}: attribute {', '.join(sorted(unknown))} on <{tag}> is not supported")
        style = {**style, **{k: v for k, v in element.items() if k in STYLE}}
        if tag in SHAPES:
            shape = PathBuilder()
            shape.add_path_from_element(element)
            parts.extend((d, tuple(style.items())) for d in shape.paths)
        for child in element:
            walk(child, style)

    walk(svg, {**STYLE, "fill": "#000"})
    if not parts:
        fail(f"{path.name}: the drawing is empty")
    return parts


def outline(drawing, box, advance, em):
    """Turn strokes into outlines and put the grid in the middle of the glyph's cell."""
    scale = em * box / GRID
    place = Transform(scale, 0, 0, -scale, advance / 2 - scale * GRID / 2, em / 2 + scale * GRID / 2)
    ink = []
    for d, style in drawing:
        style = dict(style)
        if style["fill"] != "none":
            shape = pathops.Path()
            parse_path(d, TransformPen(shape.getPen(), Transform().scale(FINE)))
            ink.append(shape)
        if style["stroke"] != "none":
            line = pathops.Path()
            parse_path(d, TransformPen(line.getPen(), Transform().scale(FINE)))
            line.stroke(float(style["stroke-width"]) * FINE, CAPS[style["stroke-linecap"]], JOINS[style["stroke-linejoin"]], 4)
            line.convertConicsToQuads()
            ink.append(line)
    merged = pathops.Path()
    pathops.union(ink, merged.getPen())
    glyph = TTGlyphPen(None)
    merged.draw(TransformPen(Cu2QuPen(glyph, max_err=0.2), place.scale(1 / FINE)))
    return glyph.glyph()


# --- fonts

def build(title, original, target, names, main_names, drawings):
    print(f"{title}: {target.relative_to(ROOT)}")
    font = TTFont(original, recalcTimestamp=False)
    em, cmap, glyf, hmtx = font["head"].unitsPerEm, font.getBestCmap(), font["glyf"], font["hmtx"]
    before = {c: (glyf[g], hmtx[g]) for c, g in cmap.items()}
    changed = by_code_point(drawings, names, main_names)

    # Code points that share a glyph change together, unless they have drawings of their own
    drawn, done = {}, {}
    for code, name in sorted(changed.items()):
        if code not in cmap:
            fail(f"{name}: U+{code:04X} is not in {original}")
        old = cmap[code]
        glyph_name = old
        if old in drawn and drawn[old] != drawings[name]:
            glyph_name = f"{old}.{code:04X}"
            for table in font["cmap"].tables:
                if code in table.cmap:
                    table.cmap[code] = glyph_name
        drawn[glyph_name] = drawings[name]
        advance = before[code][1][0]
        glyph = outline(drawings[name], CHEVRON_BOX if name.startswith("chevron-") else BOX, advance, em)
        glyf[glyph_name] = glyph
        glyph.recalcBounds(glyf)
        hmtx[glyph_name] = (advance, glyph.xMin)
        done[glyph_name] = name
        if min(glyph.xMin, glyph.yMin) < 0 or glyph.xMax > advance or glyph.yMax > em:
            print(f"  {name}: the drawing leaves the {em}x{em} cell and may be cut off")
    font.save(target)

    after = TTFont(target)
    if after.getBestCmap().keys() != cmap.keys():
        fail("the code points changed")
    for code, glyph_name in after.getBestCmap().items():
        glyph, metrics = before[code]
        if after["hmtx"][glyph_name][0] != metrics[0]:
            fail(f"the width of U+{code:04X} changed")
        if glyph_name not in done and after["glyf"][glyph_name] != glyph:
            fail(f"U+{code:04X} has no drawing but changed")
    skipped = sorted(set(drawings) - set(names))
    print(f"  {len(done)} glyphs replaced" + (f", not in this font: {', '.join(skipped)}" if skipped else ""))


def main():
    parser = argparse.ArgumentParser(description="Build the workbench and chat icon fonts from branding/icons/svg.")
    parser.add_argument("--codicons", type=Path, default=ROOT / "node_modules/@vscode/codicons/dist/codicon.ttf",
                        help="the original workbench font (default: the one in node_modules)")
    args = parser.parse_args()
    if not args.codicons.exists():
        fail(f"{args.codicons} not found: run npm install or pass --codicons")
    logging.getLogger("fontTools").setLevel(logging.ERROR)

    workbench, chat = workbench_names(), chat_names()
    drawings = {p.stem: read_svg(p) for p in sorted((HERE / "svg").glob("*.svg"))}
    unknown = [n for n in drawings if n not in workbench and n not in chat]
    if unknown:
        fail(f"no codicon is called {', '.join(unknown)} (see src/vs/base/common/codiconsLibrary.ts)")

    build("Workbench", args.codicons, HERE / "codicon.ttf", workbench, workbench, drawings)
    build("Chat", HERE / "original/codicon-chat.ttf", CHAT / "codicon.ttf", chat, workbench, drawings)


if __name__ == "__main__":
    main()
