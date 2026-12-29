# Builds the app icon from the Minecraft skin (face plus hat layer) and keeps the pixels sharp. Needs Pillow.
from PIL import Image, ImageDraw
import os
here = os.path.dirname(os.path.abspath(__file__)); ui = os.path.join(here, '..', 'src', 'ui')
s = Image.open(os.path.join(ui, 'skin.png')).convert('RGBA')
face = s.crop((8, 8, 16, 16)); face.alpha_composite(s.crop((40, 8, 48, 16)))
def icon(n):
    k = 8 if n >= 128 else 4; N = n * k
    img = face.resize((N, N), Image.NEAREST); r = int(N * .17)
    mask = Image.new('L', (N, N), 0); ImageDraw.Draw(mask).rounded_rectangle((0, 0, N - 1, N - 1), r, fill=255)
    out = Image.new('RGBA', (N, N)); out.paste(img, (0, 0), mask)
    if n >= 32: ImageDraw.Draw(out).rounded_rectangle((0, 0, N - 1, N - 1), r, outline=(255, 255, 255, 46), width=max(1, int(N * .012)))
    return out.resize((n, n), Image.LANCZOS if n % 8 else Image.BOX)
icon(512).save(os.path.join(ui, 'icon.png'))
sizes = [256, 128, 64, 48, 40, 32, 24, 20, 16]; imgs = [icon(n) for n in sizes]
imgs[0].save(os.path.join(ui, 'icon.ico'), sizes=[(n, n) for n in sizes], append_images=imgs[1:])
