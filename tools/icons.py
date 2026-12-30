"""下载技能图标，按职业拼成一张雪碧图：python -X utf8 tools/icons.py
顺序和引擎的 CraftAction 一致（从 1 开始），每格 80 像素。图标版权归 SQUARE ENIX。"""
import io, re, time, urllib.request, pathlib
from PIL import Image
root = pathlib.Path(__file__).resolve().parent.parent
read = lambda n: [l.split('\t') for l in (root/'engine/data'/n).read_text('utf-8').splitlines()]
ids, icons = read('action_ids.tsv')[1:], read('action_icons.tsv')[1:]
by = {int(a[0]): b for a, b in zip(ids, icons)}
table = re.findall(r'new\(CraftAction\.(\w+), (\d+),', (root/'engine/src/SirenCraft.Core/ActionInfo.cs').read_text('utf-8'))[1:]
cache = {}
def icon(i):
    if i not in cache:
        url = f'https://v2.xivapi.com/api/asset?path=ui/icon/{i//1000*1000:06d}/{i:06d}_hr1.tex&format=png'
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'icon-build'}), timeout=30) as r: cache[i] = Image.open(io.BytesIO(r.read())).convert('RGBA').resize((80, 80), Image.LANCZOS)
        time.sleep(0.05)
    return cache[i]
for job in range(8):
    sheet = Image.new('RGBA', (80 * 8, 80 * 5))
    for n, (name, gid) in enumerate(table): sheet.paste(icon(int(by[int(gid)][job])), (n % 8 * 80, n // 8 * 80))
    sheet.save(root/f'public/icons/{job}.webp', quality=86, method=6)
print(len(table), '个技能', len(cache), '张图标')
