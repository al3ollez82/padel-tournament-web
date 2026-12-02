#!/usr/bin/env python3
"""Generates the PWA icons (icons/) and iOS splash screens (splash/) in the app's black and gold. Run: python3 tools/make-icons.py (needs Pillow)."""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GOLD, GLOW, BLACK = (212, 175, 55), (232, 198, 90), (10, 10, 10)
FONTS = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf']
def font(px):
    for f in FONTS:
        if os.path.exists(f): return ImageFont.truetype(f, px)
    return ImageFont.load_default()

def background(w, h):
    im = Image.new('RGB', (w, h), BLACK)
    glow = Image.new('RGB', (w, h), BLACK); d = ImageDraw.Draw(glow)
    r = int(min(w, h) * 0.55); cx, cy = w // 2, int(h * 0.38)
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(70, 55, 10))
    glow = glow.filter(ImageFilter.GaussianBlur(r * 0.45))
    return Image.blend(im, glow, 0.9)

def court(d, cx, cy, w, lw, ball=True):
    """A padel court seen from above: outline, centre line, service lines, net and a ball."""
    h = int(w * 0.95); x0, y0, x1, y1 = cx - w // 2, cy - h // 2, cx + w // 2, cy + h // 2
    d.rectangle((x0, y0, x1, y1), outline=GOLD, width=lw)
    d.line((cx, y0, cx, y1), fill=GOLD, width=lw)
    d.line((x0, cy, x1, cy), fill=GLOW, width=lw)
    for y in (y0 + int(h * 0.28), y1 - int(h * 0.28)): d.line((x0, y, x1, y), fill=GOLD, width=max(1, lw // 2))
    if ball:
        r = int(w * 0.085); bx, by = cx + int(w * 0.17), cy + int(h * 0.22)
        d.ellipse((bx - r, by - r, bx + r, by + r), fill=GLOW)

def icon(size, safe=1.0, name=None, bg=None):
    im = background(size, size) if bg is None else bg
    d = ImageDraw.Draw(im)
    inner = size * safe
    court(d, size // 2, int(size * 0.44), int(inner * 0.56), max(2, int(size * 0.012)))
    f = font(int(inner * 0.2)); t = 'JVT'
    tw = d.textlength(t, font=f)
    d.text(((size - tw) / 2, size * 0.5 + inner * 0.2), t, font=f, fill=GOLD)
    return im

def save(im, rel):
    p = os.path.join(ROOT, rel); os.makedirs(os.path.dirname(p), exist_ok=True); im.save(p, optimize=True); return p

for s in (192, 256, 384, 512): save(icon(s), f'icons/icon-{s}.png')
save(icon(512, safe=0.78), 'icons/maskable-512.png')          # content inside the central 80% so Android can crop it to any shape
save(icon(192, safe=0.78), 'icons/maskable-192.png')
save(icon(180), 'icons/apple-touch-icon.png')                   # iOS rounds the corners itself
save(icon(32).resize((32, 32)), 'icons/favicon-32.png')

# iOS splash screens (portrait): width, height in device pixels, CSS width, CSS height, pixel ratio
SPLASH = [(1320, 2868, 440, 956, 3), (1206, 2622, 402, 874, 3), (1290, 2796, 430, 932, 3), (1179, 2556, 393, 852, 3), (1284, 2778, 428, 926, 3),
          (1170, 2532, 390, 844, 3), (1125, 2436, 375, 812, 3), (1242, 2688, 414, 896, 3), (828, 1792, 414, 896, 2), (1242, 2208, 414, 736, 3),
          (750, 1334, 375, 667, 2), (640, 1136, 320, 568, 2), (2048, 2732, 1024, 1366, 2), (1668, 2388, 834, 1194, 2), (1640, 2360, 820, 1180, 2),
          (1668, 2224, 834, 1112, 2), (1536, 2048, 768, 1024, 2)]
links = []
for w, h, cw, ch, r in SPLASH:
    im = background(w, h); d = ImageDraw.Draw(im)
    u = min(w, h)
    court(d, w // 2, int(h * 0.42), int(u * 0.42), max(3, int(u * 0.008)))
    f = font(int(u * 0.13)); tw = d.textlength('JVT', font=f); d.text(((w - tw) / 2, h * 0.42 + u * 0.27), 'JVT', font=f, fill=GOLD)
    f2 = font(int(u * 0.04)); t2 = 'PADEL COMMUNITY'; tw2 = d.textlength(t2, font=f2) + len(t2) * u * 0.008
    x = (w - tw2) / 2
    for ch_ in t2: d.text((x, h * 0.42 + u * 0.27 + u * 0.17), ch_, font=f2, fill=(156, 150, 138)); x += d.textlength(ch_, font=f2) + u * 0.008
    save(im, f'splash/splash-{w}x{h}.png')
    links.append(f'  <link rel="apple-touch-startup-image" href="splash/splash-{w}x{h}.png" media="(device-width: {cw}px) and (device-height: {ch}px) and (-webkit-device-pixel-ratio: {r}) and (orientation: portrait)">')
open(os.path.join(ROOT, 'splash', 'links.html'), 'w').write('\n'.join(links) + '\n')
print('icons and', len(SPLASH), 'splash screens written')
