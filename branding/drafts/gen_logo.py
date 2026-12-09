#!/usr/bin/env python3
"""Generate draft SVG concepts for 'The Blind Leading the Blind' logo + a review page."""
import os, sys, itertools

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)

INK = "#1b1b1f"
BG = "#ecebe6"
GREEN = "#2ea043"
RED = "#e5534b"
WHITE = "#ffffff"

_ids = itertools.count()


def uid(p):
    return f"{p}{next(_ids)}"


def line(x1, y1, x2, y2, w, color=INK):
    return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="{w}" stroke-linecap="round"/>'


def path(d, w, color=INK, fill="none"):
    return f'<path d="{d}" stroke="{color}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round" fill="{fill}"/>'


def band(cx, cy, r, color, sign, tilt=0):
    """Blindfold band clipped to a round head, knot tails at the back (left)."""
    cid = uid("h")
    s = f'<clipPath id="{cid}"><circle cx="{cx}" cy="{cy}" r="{r}"/></clipPath>'
    s += f'<g transform="rotate({tilt} {cx} {cy})">'
    s += f'<rect x="{cx - r - 2}" y="{cy - 12}" width="{2 * r + 4}" height="20" fill="{color}" clip-path="url(#{cid})"/>'
    # knot tails
    s += path(f"M{cx - r + 2},{cy - 2} q-16,-4 -26,-16", 7, color)
    s += path(f"M{cx - r + 2},{cy - 2} q-18,6 -28,4", 7, color)
    if sign:
        s += f'<text x="{cx + r * 0.35}" y="{cy + 6}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="20" fill="{WHITE}" text-anchor="middle">{sign}</text>'
    s += "</g>"
    return s


def legs(stride=1.0):
    s = path(f"M-4,-135 L{-26 * stride},-68 L{-50 * stride},0", 28)
    s += path(f"M6,-135 L{30 * stride},-72 L{42 * stride},0", 28)
    s += line(42 * stride, 0, 42 * stride + 20, 0, 18)
    s += line(-50 * stride, 0, -50 * stride + 18, 2, 18)
    return s


def person(x, y, band_color, sign, arms="", extra="", scale=1.0, tilt=0, stride=1.0):
    """Pictogram person, local origin = between the feet on the ground, facing right."""
    s = f'<g transform="translate({x} {y}) scale({scale})">'
    s += legs(stride)
    s += path("M12,-245 L-2,-140", 62)
    s += f'<circle cx="26" cy="-300" r="34" fill="{INK}"/>'
    s += band(26, -300, 34, band_color, sign, tilt)
    s += arms
    s += extra
    s += "</g>"
    return s


def robot(x, y, band_color, sign, arms="", extra="", scale=1.0, stride=1.0):
    s = f'<g transform="translate({x} {y}) scale({scale})">'
    s += legs(stride)
    s += f'<rect x="-30" y="-258" width="70" height="128" rx="18" fill="{INK}"/>'
    s += f'<circle cx="5" cy="-215" r="9" fill="{BG}"/><circle cx="5" cy="-215" r="4" fill="{GREEN}"/>'
    s += line(-14, -180, 24, -180, 5, BG)
    s += line(-14, -166, 14, -166, 5, BG)
    # neck
    s += line(8, -262, 10, -272, 16)
    # head (chin up — tilted back a bit)
    s += '<g transform="rotate(-10 12 -305)">'
    s += f'<rect x="-24" y="-345" width="76" height="72" rx="16" fill="{INK}"/>'
    s += line(14, -345, 14, -372, 6) + f'<circle cx="14" cy="-378" r="9" fill="{RED}"/>'
    cid = uid("r")
    s += f'<clipPath id="{cid}"><rect x="-24" y="-345" width="76" height="72" rx="16"/></clipPath>'
    s += f'<rect x="-26" y="-322" width="80" height="20" fill="{band_color}" clip-path="url(#{cid})"/>'
    s += path("M-22,-312 q-16,-4 -26,-16", 7, band_color) + path("M-22,-312 q-18,6 -28,4", 7, band_color)
    s += f'<text x="30" y="-305" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="20" fill="{WHITE}" text-anchor="middle">{sign}</text>'
    # smug mouth
    s += path("M18,-288 q12,8 24,-2", 5, BG)
    s += "</g>"
    s += arms + extra
    s += "</g>"
    return s


def cane(hx, hy, tx, ty, bend=0):
    """Cane held at (hx,hy) with a hook handle, tip at (tx,ty)."""
    mx, my = (hx + tx) / 2 + bend, (hy + ty) / 2
    s = path(f"M{hx},{hy} Q{mx},{my} {tx},{ty}", 7)
    s += path(f"M{hx},{hy} q-2,-22 14,-24 q14,0 12,16", 7)
    return s


def hole(cx, cy, rx=95, ry=20):
    return f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{INK}"/>'


def svg(w, h, body, bg=True):
    b = f'<rect width="{w}" height="{h}" fill="{BG}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{b}{body}</svg>'


def ground(y, x1=30, x2=870):
    return line(x1, y, x2, y, 3, "#c9c7bf")


def notes(x, y):
    return (f'<text x="{x}" y="{y}" font-family="Arial, sans-serif" font-size="34" fill="{INK}">♪</text>'
            f'<text x="{x + 26}" y="{y - 26}" font-family="Arial, sans-serif" font-size="26" fill="{INK}">♫</text>')


def sweat(x, y):
    return f'<path d="M{x},{y} q-9,14 0,20 q9,-6 0,-20z" fill="#5aa9e6"/>'


def qmark(x, y, size=40):
    return f'<text x="{x}" y="{y}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="{size}" fill="{INK}">?</text>'


def motion(x, y, n=3):
    return "".join(line(x - 30, y + i * 22, x, y + i * 22, 5, "#a5a39b") for i in range(n))


# ---------------------------------------------------------------- concept 1
def concept_accept_all():
    G = 470
    body = ground(G)
    body += hole(700, G + 2, 100, 20)
    # sign
    body += line(803, G, 803, G - 190, 10)
    body += f'<rect x="728" y="{G - 250}" width="150" height="62" rx="10" fill="{GREEN}"/>'
    body += f'<text x="803" y="{G - 210}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="22" fill="{WHITE}" text-anchor="middle">Accept All ✓</text>'
    body += path(f"M760,{G - 175} q-40,40 -50,120", 6, GREEN)
    body += path(f"M694,{G - 70} l16,20 l14,-22", 6, GREEN)
    # robot leader
    r_arms = path("M20,-230 L52,-190 L70,-170", 22)  # front arm to cane
    r_arms += cane(70, -170, 230, 0, bend=-10)
    r_arms += path("M-10,-230 L-34,-180 L-30,-150", 22)  # back arm (follower holds)
    body += robot(470, G, GREEN, "+", arms=r_arms, extra=notes(70, -390))
    # human follower
    h_arms = path("M20,-235 Q90,-205 150,-210", 22)  # hand on robot's back arm/shoulder
    cup = (f'<rect x="-62" y="-208" width="28" height="34" rx="5" fill="{WHITE}" stroke="{INK}" stroke-width="5"/>'
           + path("M-34,-198 q14,2 12,14 q-2,8 -12,8", 5)
           + path("M-54,-222 q-6,-10 2,-20", 4, "#a5a39b") + path("M-42,-222 q-6,-10 2,-20", 4, "#a5a39b"))
    h_arms += path("M0,-232 L-28,-185 L-44,-186", 22) + cup
    body += person(300, G, RED, "−", arms=h_arms, extra=sweat(-6, -350) + qmark(56, -350, 36), stride=0.85)
    body += motion(160, G - 250)
    # caption
    body += f'<text x="450" y="535" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="28" fill="{INK}" text-anchor="middle">the blind leading the blind</text>'
    return svg(900, 560, body)


# ---------------------------------------------------------------- concept 2
def concept_conga():
    G = 470
    body = ground(G)
    hx = 720
    body += hole(hx, G + 2, 105, 22)
    # leader half sunk in the hole
    cid = uid("sink")
    body += f'<clipPath id="{cid}"><rect x="0" y="0" width="900" height="{G + 2}"/></clipPath>'
    sunk_arms = path("M20,-235 L50,-300 L60,-360", 22) + cane(60, -360, 120, -500, bend=10)
    sunk_arms += path("M0,-235 L-30,-300 L-30,-350", 22)
    body += f'<g clip-path="url(#{cid})">' + person(hx - 30, G + 190, GREEN, "+", arms=sunk_arms) + "</g>"
    body += f'<text x="{hx + 70}" y="{G - 300}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="46" fill="{RED}">!!</text>'
    # three marching followers, each with hand forward on the next one's shoulder
    xs = [520, 360, 200]
    colors = [RED, GREEN, RED]
    signs = ["−", "+", "−"]
    for i, (x, c, sg) in enumerate(zip(xs, colors, signs)):
        a = path("M20,-235 Q90,-215 150,-238", 22)
        a += path("M0,-232 L-26,-185 L-20,-150", 22)
        extra = ""
        if i == 0:
            extra = qmark(60, -355, 34)
        if i == 2:
            extra = notes(70, -370)
        body += person(x, G, c, sg, arms=a, extra=extra, stride=0.9)
    body += motion(120, G - 240)
    # cat at the back, holding the last person's back leg
    body += cat(95, G)
    body += f'<text x="450" y="535" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="28" fill="{INK}" text-anchor="middle">the blind leading the blind</text>'
    return svg(900, 560, body)


def cat(x, y, band_color=GREEN, scale=1.0):
    s = f'<g transform="translate({x} {y}) scale({scale})">'
    s += path("M-48,-50 q-40,-20 -26,-70 q6,-16 18,-10", 12)  # tail
    s += f'<ellipse cx="0" cy="-46" rx="52" ry="28" fill="{INK}"/>'
    s += line(-30, -30, -34, 0, 12) + line(-12, -30, -8, 0, 12) + line(26, -30, 30, 0, 12)
    s += path("M34,-58 L60,-70 L80,-100", 12)  # paw reaching forward
    s += f'<circle cx="44" cy="-86" r="27" fill="{INK}"/>'
    s += f'<path d="M22,-100 L24,-130 L42,-110z" fill="{INK}"/><path d="M48,-110 L66,-128 L66,-98z" fill="{INK}"/>'
    s += band(44, -86, 27, band_color, "", 0)
    s += path("M52,-72 q6,5 12,0", 3, BG)
    s += "</g>"
    return s


# ---------------------------------------------------------------- concept 3
def concept_hole_eyes():
    G = 470
    body = ground(G)
    hx = 690
    body += hole(hx, G + 4, 120, 30)
    # eyes in the hole looking up at the visitors
    for ex in (hx - 34, hx + 22):
        body += f'<ellipse cx="{ex}" cy="{G + 2}" rx="18" ry="13" fill="{WHITE}"/>'
        body += f'<circle cx="{ex - 6}" cy="{G - 3}" r="6" fill="{INK}"/>'
    body += path(f"M{hx - 50},{G - 18} q16,-10 30,-2", 5, BG)  # raised brow
    body += path(f"M{hx + 8},{G - 20} q16,-8 30,2", 5, BG)
    # speech bubble from the hole
    body += f'<rect x="{hx - 10}" y="{G - 150}" width="190" height="56" rx="26" fill="{WHITE}" stroke="{INK}" stroke-width="4"/>'
    body += f'<path d="M{hx + 30},{G - 96} l-14,40 l36,-40z" fill="{WHITE}" stroke="{INK}" stroke-width="4" stroke-linejoin="round"/>'
    body += f'<rect x="{hx + 18}" y="{G - 99}" width="34" height="6" fill="{WHITE}"/>'
    body += f'<text x="{hx + 85}" y="{G - 114}" font-family="system-ui, sans-serif" font-weight="800" font-size="24" fill="{INK}" text-anchor="middle">ooh, visitors!</text>'
    # two classic figures; leader's cane already pokes the hole and bends
    l_arms = path("M20,-230 L52,-190 L66,-172", 22) + cane(66, -172, 180, 4, bend=-34)
    l_arms += path("M-6,-232 L-30,-185 L-26,-150", 22)
    body += person(460, G, GREEN, "+", arms=l_arms, extra=notes(70, -380))
    f_arms = path("M20,-235 Q90,-205 150,-214", 22)
    f_arms += path("M0,-232 L-28,-185 L-34,-150", 22) + cane(-34, -150, -110, 0, bend=6)
    body += person(300, G, RED, "−", arms=f_arms, extra=sweat(-6, -352))
    body += f'<text x="450" y="535" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="28" fill="{INK}" text-anchor="middle">the blind leading the blind</text>'
    return svg(900, 560, body)


# ---------------------------------------------------------------- icons
def icon_two_heads():
    s = f'<rect x="8" y="8" width="240" height="240" rx="54" fill="{INK}"/>'
    for cx, c, sg in ((92, RED, "−"), (166, GREEN, "+")):
        cid = uid("ih")
        s += f'<circle cx="{cx}" cy="128" r="62" fill="{INK}"/><circle cx="{cx}" cy="128" r="58" fill="{BG}"/>'
        s += f'<clipPath id="{cid}"><circle cx="{cx}" cy="128" r="58"/></clipPath>'
        s += f'<rect x="{cx - 60}" y="104" width="120" height="40" fill="{c}" clip-path="url(#{cid})"/>'
        s += f'<text x="{cx + 12}" y="137" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="34" fill="{WHITE}" text-anchor="middle">{sg}</text>'
    # hand on shoulder hint: little smile on front head
    s += path("M164,170 q14,12 28,0", 8, INK)
    return svg(256, 256, s, bg=False)


def icon_diff_band():
    s = f'<rect x="8" y="8" width="240" height="240" rx="54" fill="{BG}"/>'
    s += f'<circle cx="128" cy="134" r="88" fill="{INK}"/>'
    cid = uid("ib")
    s += f'<clipPath id="{cid}"><circle cx="128" cy="134" r="88"/></clipPath>'
    s += f'<rect x="30" y="98" width="98" height="46" fill="{RED}" clip-path="url(#{cid})"/>'
    s += f'<rect x="128" y="98" width="100" height="46" fill="{GREEN}" clip-path="url(#{cid})"/>'
    s += f'<text x="86" y="135" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="40" fill="{WHITE}" text-anchor="middle">−</text>'
    s += f'<text x="170" y="136" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="40" fill="{WHITE}" text-anchor="middle">+</text>'
    s += path("M100,186 q28,-16 56,0", 9, BG)  # worried mouth
    s += f'<path d="M196,72 q-12,18 0,26 q12,-8 0,-26z" fill="#5aa9e6"/>'
    return svg(256, 256, s, bg=False)


def icon_cane_hole():
    s = f'<rect x="8" y="8" width="240" height="240" rx="54" fill="{BG}"/>'
    s += f'<ellipse cx="150" cy="200" rx="70" ry="18" fill="{INK}"/>'
    s += f'<circle cx="88" cy="88" r="44" fill="{INK}"/>'
    cid = uid("ic")
    s += f'<clipPath id="{cid}"><circle cx="88" cy="88" r="44"/></clipPath>'
    s += f'<rect x="40" y="72" width="100" height="26" fill="{GREEN}" clip-path="url(#{cid})"/>'
    s += path("M100,150 Q130,170 150,198", 12)
    s += path("M100,150 q-4,-26 16,-28 q18,0 14,20", 12)
    s += f'<text x="190" y="120" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="64" fill="{RED}">?</text>'
    return svg(256, 256, s, bg=False)


concepts = [
    ("1-accept-all", "1 · Accept All", "Robot AI bịt mắt (dải xanh +) huýt sáo dẫn đường, dev (dải đỏ −) cầm cà phê đi theo, đổ mồ hôi. Biển “Accept All ✓” chỉ thẳng xuống hố.", concept_accept_all()),
    ("2-conga", "2 · Đoàn tàu conga", "Ba người bịt mắt nắm vai nhau, mèo bịt mắt đi cuối. Người dẫn đầu đã rơi xuống hố, chỉ còn thò gậy lên, cả hàng vẫn đi tiếp.", concept_conga()),
    ("3-hole-eyes", "3 · Cái hố biết nhìn", "Bố cục giống ảnh gốc, nhưng trong hố có đôi mắt nhìn lên: “ooh, visitors!”. Gậy chọc trúng hố đến cong mà người cầm vẫn bước.", concept_hole_eyes()),
]
icons = [
    ("icon-a-two-heads", "Icon A · Hai cái đầu", icon_two_heads()),
    ("icon-b-diff-band", "Icon B · Dải bịt mắt diff", icon_diff_band()),
    ("icon-c-cane-hole", "Icon C · Gậy và hố", icon_cane_hole()),
]

for slug, _, _, s in concepts:
    open(os.path.join(OUT, f"{slug}.svg"), "w").write(s)
for slug, _, s in icons:
    open(os.path.join(OUT, f"{slug}.svg"), "w").write(s)

cards = "".join(
    f'<section class="card"><h2>{t}</h2><p>{d}</p><img src="{slug}.svg" alt="{t}"></section>'
    for slug, t, d, _ in concepts)
icon_rows = "".join(
    f'<section class="card"><h2>{t}</h2><div class="sizes">'
    + "".join(f'<figure><img src="{slug}.svg" width="{px}" height="{px}"><figcaption>{px}px</figcaption></figure>' for px in (16, 32, 64, 128, 256))
    + '</div><div class="sizes dark">'
    + "".join(f'<figure><img src="{slug}.svg" width="{px}" height="{px}"><figcaption>{px}px</figcaption></figure>' for px in (16, 32, 64, 128))
    + "</div></section>"
    for slug, t, _ in icons)

html = f"""<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><title>Logo drafts — The Blind Leading the Blind</title>
<style>
body{{font-family:system-ui,sans-serif;background:#f6f5f1;color:#1b1b1f;margin:0;padding:32px;max-width:1000px;margin:auto}}
h1{{font-size:26px;margin:0 0 4px}} .sub{{color:#666;margin:0 0 28px}}
h2{{font-size:18px;margin:0 0 6px}} p{{margin:0 0 14px;color:#444;line-height:1.45}}
.card{{background:#fff;border:1px solid #e2e0d8;border-radius:14px;padding:20px;margin-bottom:24px}}
.card>img{{width:100%;height:auto;border-radius:8px;display:block}}
.sizes{{display:flex;gap:24px;align-items:flex-end;flex-wrap:wrap;padding:14px;border-radius:10px}}
.sizes.dark{{background:#1f1f24;margin-top:10px}} .sizes.dark figcaption{{color:#aaa}}
figure{{margin:0;text-align:center}} figcaption{{font-size:12px;color:#777;margin-top:6px}}
</style></head><body>
<h1>The Blind Leading the Blind — bản nháp logo</h1>
<p class="sub">Nháp SVG, xanh = dòng <b>+</b>, đỏ = dòng <b>−</b> của diff. Chọn hướng nào thì tôi sẽ làm kỹ tiếp.</p>
<h1 style="font-size:20px;margin-bottom:14px">Hình minh hoạ</h1>
{cards}
<h1 style="font-size:20px;margin-bottom:14px">Icon app (xem ở các cỡ nhỏ, nền sáng và tối)</h1>
{icon_rows}
</body></html>"""
open(os.path.join(OUT, "index.html"), "w").write(html)
print("ok", OUT)
