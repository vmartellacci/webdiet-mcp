# Junta imagens numa folha horizontal: python3 test/sheet.py <pasta> <padrão> <saida>
import sys, glob
from PIL import Image
fs = sorted(glob.glob(sys.argv[1] + '/' + sys.argv[2]))
ims = [Image.open(f).convert('RGB') for f in fs]
h = 540; ims = [i.resize((int(i.width * h / i.height), h)) for i in ims]
s = Image.new('RGB', (sum(i.width for i in ims) + 8 * (len(ims) - 1), h), 'white'); x = 0
for i in ims: s.paste(i, (x, 0)); x += i.width + 8
s.save(sys.argv[3], quality=82); print(sys.argv[3], len(ims))
