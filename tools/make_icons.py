# Generates the app icons and the Fire TV banner. Run: python3 tools/make_icons.py
import os
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = '/usr/share/fonts/opentype/inter/InterDisplay-Black.otf'
INK, CORAL, LILAC, GROUND = (37, 35, 58), (233, 150, 122), (220, 211, 255), (238, 240, 247)

def icon(size, path, bg=LILAC):
    s = size * 4
    im = Image.new('RGB', (s, s), bg)
    d = ImageDraw.Draw(im)
    f = ImageFont.truetype(FONT, int(s * 0.62))
    w = d.textlength('z', font=f)
    dot = int(s * 0.11)
    total = w + dot * 1.3
    x = (s - total) / 2
    asc, desc = f.getmetrics()
    bbox = d.textbbox((0, 0), 'z', font=f)
    y = (s - (bbox[3] - bbox[1])) / 2 - bbox[1]
    d.text((x, y), 'z', font=f, fill=INK)
    base = y + bbox[3]
    d.ellipse([x + w + dot * 0.3, base - dot, x + w + dot * 1.3, base], fill=CORAL)
    im.resize((size, size), Image.LANCZOS).save(path)

def banner(path, w=320, h=180):
    s = 4
    W, H = w * s, h * s
    im = Image.new('RGB', (W, H), GROUND)
    d = ImageDraw.Draw(im)
    text = 'from zach'
    # Size the wordmark so text plus dot fill about 74% of the width.
    size = 100
    f = ImageFont.truetype(FONT, size)
    tw = d.textlength(text, font=f)
    size = int(size * (0.74 * W) / (tw * 1.08))
    f = ImageFont.truetype(FONT, size)
    tw = d.textlength(text, font=f)
    dot = int(size * 0.23)
    x = (W - tw - dot * 1.35) / 2
    bbox = d.textbbox((0, 0), text, font=f)
    y = (H - (bbox[3] - bbox[1])) / 2 - bbox[1]
    d.text((x, y), text, font=f, fill=INK)
    base = y + bbox[3]
    d.ellipse([x + tw + dot * 0.35, base - dot, x + tw + dot * 1.35, base], fill=CORAL)
    im.resize((w, h), Image.LANCZOS).save(path)

web = os.path.join(ROOT, 'web', 'send')
icon(192, os.path.join(web, 'icon-192.png'))
icon(512, os.path.join(web, 'icon-512.png'))
res = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res')
for name, px in [('mdpi', 512), ('hdpi', 512), ('xhdpi', 512), ('xxhdpi', 512), ('xxxhdpi', 512)]:
    os.makedirs(os.path.join(res, f'mipmap-{name}'), exist_ok=True)
    icon(px, os.path.join(res, f'mipmap-{name}', 'ic_launcher.png'))
os.makedirs(os.path.join(res, 'drawable'), exist_ok=True)
banner(os.path.join(res, 'drawable', 'banner.png'))
for name, (bw, bh) in [('xhdpi', (640, 360)), ('xxhdpi', (960, 540)), ('xxxhdpi', (1280, 720))]:
    os.makedirs(os.path.join(res, f'drawable-{name}'), exist_ok=True)
    banner(os.path.join(res, f'drawable-{name}', 'banner.png'), bw, bh)
print('icons ok')
