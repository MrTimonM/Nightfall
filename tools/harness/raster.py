"""Draws the harness primitive list to PNG. stdin: JSON {jobs:[{out,w,h,round,corner,prims,font}]}."""
import json, math, sys
from PIL import Image, ImageDraw, ImageFont, ImageChops

S = 3
fonts, images = {}, {}


def font(path, size):
    k = max(1, round(size * S))
    if k not in fonts:
        fonts[k] = ImageFont.truetype(path, k)
    return fonts[k]


def load(path):
    if path not in images:
        images[path] = Image.open(path).convert("RGBA")
    return images[path]


def rgb(c):
    return (c >> 16 & 255, c >> 8 & 255, c & 255)


def bounds(p):
    k = p["k"]
    if k in ("rect", "srect", "arc", "pie"):
        return p["x"], p["y"], p["x"] + p["w"], p["y"] + p["h"]
    if k in ("ell", "sell"):
        m = p.get("lw", 0)
        return p["cx"] - p["rx"] - m, p["cy"] - p["ry"] - m, p["cx"] + p["rx"] + m, p["cy"] + p["ry"] + m
    if k in ("line", "poly"):
        m = p.get("lw", 0) + 1
        xs, ys = [q[0] for q in p["p"]], [q[1] for q in p["p"]]
        return min(xs) - m, min(ys) - m, max(xs) + m, max(ys) + m
    ls = p["lines"]
    return min(l["x"] for l in ls) - 2, min(l["y"] for l in ls) - 2, max(l["x"] + l["w"] for l in ls) + 4, max(l["y"] for l in ls) + p["size"] * 1.5


def shape(d, p, ox, oy, fill, fpath):
    k = p["k"]
    s = lambda v, o=0: (v - o) * S
    if k == "rect" or k == "srect":
        if p["w"] <= 0 or p["h"] <= 0:
            return
        box = [s(p["x"], ox), s(p["y"], oy), s(p["x"] + p["w"], ox) - 1, s(p["y"] + p["h"], oy) - 1]
        r = min(p["r"], p["w"] / 2, p["h"] / 2) * S
        if k == "rect":
            d.rounded_rectangle(box, r, fill=fill) if r > 0 else d.rectangle(box, fill=fill)
        else:
            d.rounded_rectangle(box, r, outline=fill, width=max(1, round(p["lw"] * S)))
    elif k == "ell":
        d.ellipse([s(p["cx"] - p["rx"], ox), s(p["cy"] - p["ry"], oy), s(p["cx"] + p["rx"], ox), s(p["cy"] + p["ry"], oy)], fill=fill)
    elif k == "sell":
        m = p["lw"] / 2
        d.ellipse([s(p["cx"] - p["rx"] - m, ox), s(p["cy"] - p["ry"] - m, oy), s(p["cx"] + p["rx"] + m, ox), s(p["cy"] + p["ry"] + m, oy)], outline=fill, width=max(1, round(p["lw"] * S)))
    elif k in ("arc", "pie"):
        box = [s(p["x"], ox), s(p["y"], oy), s(p["x"] + p["w"], ox), s(p["y"] + p["h"], oy)]
        a0, a1 = sorted((p["a0"], p["a1"]))
        if a1 - a0 >= 360:
            a0, a1 = 0, 360
        if box[2] <= box[0] or box[3] <= box[1] or a1 == a0:
            return
        if k == "arc":
            d.arc(box, a0, a1, fill=fill, width=max(1, round(p["lw"] * S)))
        else:
            d.pieslice(box, a0, a1, fill=fill)
    elif k == "line":
        q = [(s(x, ox), s(y, oy)) for x, y in p["p"]]
        if len(q) > 1:
            d.line(q, fill=fill, width=max(1, round(p["lw"] * S)), joint="curve")
    elif k == "poly":
        q = [(s(x, ox), s(y, oy)) for x, y in p["p"]]
        if len(q) > 2:
            d.polygon(q, fill=fill)
    elif k == "text":
        f = font(fpath, p["size"])
        for l in p["lines"]:
            d.text((s(l["x"], ox), s(l["y"], oy)), l["t"], font=f, fill=fill)


def paste(dst, src, x, y, alpha=255):
    if alpha < 255:
        src = src.copy()
        src.putalpha(src.getchannel("A").point(lambda v: v * alpha // 255))
    x, y = round(x), round(y)
    sx, sy = max(0, -x), max(0, -y)
    ex, ey = min(src.width, dst.width - x), min(src.height, dst.height - y)
    if ex > sx and ey > sy:
        dst.alpha_composite(src, (x + sx, y + sy), (sx, sy, ex, ey))


def draw_img(dst, p):
    a = max(0, min(255, round(p["alpha"])))
    if a == 0:
        return
    if not p["file"]:
        ImageDraw.Draw(dst).rectangle([p["x"] * S, p["y"] * S, (p["x"] + p["w"]) * S, (p["y"] + p["h"]) * S], fill=(255, 0, 255, 255))
        return
    im = load(p["file"])
    w, h = im.size
    if p.get("scale"):
        w, h = w * p["scale"][0], h * p["scale"][1]
    im = im.resize((max(1, round(w * S)), max(1, round(h * S))), Image.BICUBIC)
    box = Image.new("RGBA", (max(1, round(p["w"] * S)), max(1, round(p["h"] * S))))
    paste(box, im, p["px"] * S, p["py"] * S)
    if p["angle"]:
        box = box.rotate(-p["angle"], Image.BICUBIC, center=(p["cx"] * S, p["cy"] * S))
    paste(dst, box, p["x"] * S, p["y"] * S, a)


def render(dst, prims, fpath, opaque):
    """opaque: the target has a solid background, so solid shapes can be drawn directly."""
    d = ImageDraw.Draw(dst)
    for p in prims:
        k = p["k"]
        if k == "img":
            draw_img(dst, p)
            continue
        if k == "layer":
            if p["w"] <= 0 or p["h"] <= 0:
                continue
            h = min(p["h"], dst.height / S * 4)
            lay = Image.new("RGBA", (round(p["w"] * S), round(h * S)))
            items = p["items"]
            if p.get("dy"):
                lay2 = Image.new("RGBA", (lay.width, lay.height + round(-p["dy"] * S)))
                render(lay2, items, fpath, False)
                paste(lay, lay2, 0, p["dy"] * S)
            else:
                render(lay, items, fpath, False)
            paste(dst, lay, p["x"] * S, p["y"] * S, max(0, min(255, round(p["alpha"]))))
            continue
        if k == "clear":
            d.rectangle([p["x"] * S, p["y"] * S, (p["x"] + p["w"]) * S - 1, (p["y"] + p["h"]) * S - 1], fill=(0, 0, 0, 0))
            continue
        a = max(0, min(255, round(p["alpha"])))
        if a == 0 or (k in ("line", "poly") and not p["p"]) or (k == "text" and not p["lines"]):
            continue
        col = rgb(p["color"])
        if a == 255 and (opaque or k != "text"):
            shape(d, p, 0, 0, col + (255,), fpath)
            continue
        x0, y0, x1, y1 = bounds(p)
        x0, y0 = max(0, math.floor(x0)), max(0, math.floor(y0))
        x1, y1 = min(dst.width / S, math.ceil(x1) + 1), min(dst.height / S, math.ceil(y1) + 1)
        if x1 <= x0 or y1 <= y0:
            continue
        mask = Image.new("L", (round((x1 - x0) * S), round((y1 - y0) * S)))
        shape(ImageDraw.Draw(mask), p, x0, y0, a, fpath)
        tile = Image.new("RGBA", mask.size, col + (0,))
        tile.putalpha(mask)
        dst.alpha_composite(tile, (round(x0 * S), round(y0 * S)))


def job(j):
    w, h = j["w"], j["h"]
    im = Image.new("RGBA", (w * S, h * S), (0, 0, 0, 255))
    render(im, j["prims"], j["font"], True)
    if j.get("mask", True):
        m = Image.new("L", im.size, 0)
        d = ImageDraw.Draw(m)
        if j["round"]:
            d.ellipse([0, 0, w * S - 1, h * S - 1], fill=255)
        else:
            d.rounded_rectangle([0, 0, w * S - 1, h * S - 1], j["corner"] * S, fill=255)
        im = Image.composite(im, Image.new("RGBA", im.size, (38, 38, 38, 255)), m)
    im.convert("RGB").resize((w, h), Image.LANCZOS).save(j["out"])


for j in json.loads(sys.stdin.buffer.read().decode("utf-8"))["jobs"]:
    job(j)
