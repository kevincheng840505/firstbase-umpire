# Paint the sponsor print off the Sports_Male chest (Kevin: no team names/logos). Copies fabric from just below.
import sys
from PIL import Image, ImageFilter
import os
X0, Y0, X1, Y1, DY = [int(v) for v in os.environ.get("BOX","432,560,600,692,132").split(",")]
for f in sys.argv[1:]:
    im = Image.open(f).convert('RGB')
    patch = im.crop((X0, Y0 + DY, X1, Y1 + DY))
    m = Image.new('L', (X1 - X0, Y1 - Y0), 0); m.paste(255, (10, 10, X1 - X0 - 10, Y1 - Y0 - 10)); m = m.filter(ImageFilter.GaussianBlur(5))
    im.paste(patch, (X0, Y0), m); im.save(f, quality=88)
