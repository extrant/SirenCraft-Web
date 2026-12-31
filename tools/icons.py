"""技能图标按职业拼成雪碧图：python -X utf8 tools/icons.py [引擎目录]
顺序和 src/skills.json 一致，每格 80 像素，一行 8 个，至少 5 行。public/icons/made.json 记着每格用的是哪个图标：
没变的从旧图里剪，只下载新出现的；全都没变就什么也不做。已经删掉的技能留着原来的图标。图标版权归 SQUARE ENIX。"""
import csv, io, json, pathlib, re, sys, time, urllib.request
root = pathlib.Path(__file__).resolve().parent.parent
engine = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else root/'engine'
out, made = root/'public/icons', root/'public/icons/made.json'
read = lambda n: list(csv.reader((engine/'data'/n).read_text('utf-8-sig').splitlines(), delimiter='\t'))[1:]
icons = {a[0]: [int(x) for x in b] for a, b in zip(read('action_ids.tsv'), read('action_icons.tsv'))}
game = {k: v for k, v in re.findall(r'new\(CraftAction\.(\w+), (\d+),', (engine/'src/SirenCraft.Core/ActionInfo.cs').read_text('utf-8')) if v != '0'}
skills = json.loads((root/'src/skills.json').read_text('utf-8'))
old = json.loads(made.read_text('utf-8')) if made.exists() else []
want = [icons.get(game[s['id']]) or (old[i] if i < len(old) else None) for i, s in enumerate(skills)]
if want == old and all((out/f'{j}.webp').exists() for j in range(8)): print('技能图标没变'); sys.exit()
from PIL import Image
sheets = [Image.open(out/f'{j}.webp').convert('RGBA') if (out/f'{j}.webp').exists() else None for j in range(8)] if old else [None] * 8
at = {x: (j, n) for n, row in enumerate(old) if row for j, x in enumerate(row) if sheets[j]}
cache = {}
def icon(x):
    if x not in cache:
        if x in at: j, n = at[x]; cache[x] = sheets[j].crop((n % 8 * 80, n // 8 * 80, n % 8 * 80 + 80, n // 8 * 80 + 80))
        else:
            url = f'https://v2.xivapi.com/api/asset?path=ui/icon/{x//1000*1000:06d}/{x:06d}_hr1.tex&format=png'
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'icon-build'}), timeout=30) as r: cache[x] = Image.open(io.BytesIO(r.read())).convert('RGBA').resize((80, 80), Image.LANCZOS)
            time.sleep(0.05)
    return cache[x]
done = []
for job in range(8):
    sheet = Image.new('RGBA', (80 * 8, 80 * max(5, -(-len(want) // 8))))
    for n, row in enumerate(want):
        if row: sheet.paste(icon(row[job]), (n % 8 * 80, n // 8 * 80))
    done.append(sheet)
# 全都下到了才写，下到一半断了旧图还在
for job, sheet in enumerate(done): sheet.save(out/f'{job}.webp', quality=90, method=6)
made.write_text('[\n' + ',\n'.join(json.dumps(r) for r in want) + '\n]\n', 'utf-8')
print(f'技能图标重做好了：{len(want)} 格，新下载 {len([x for x in cache if x not in at])} 张')
