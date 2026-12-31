// 把编译好的引擎和游戏数据放进 public/，两者都不进库
import { createHash } from 'node:crypto';
import { build } from './skills.mjs';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
const fw = 'wasm/dist/wwwroot/_framework';
if (!existsSync(fw + '/dotnet.native.wasm')) { console.error('还没有编译引擎，先运行 npm run engine'); process.exit(1); }
// 技能表跟着引擎和数据走；图标要联网下载，这里只查对不对得上
const skills = build(), cells = JSON.parse(readFileSync('public/icons/made.json', 'utf8')), lines = f => readFileSync('engine/data/' + f, 'utf8').trimEnd().split(/\r?\n/).slice(1).map(l => l.split('\t'));
const pictures = new Set(lines('action_icons.tsv').map(r => r.join()));
if (cells.length !== skills.length || skills.some((s, i) => !s.gone && !pictures.has(cells[i]?.join()))) { console.error('技能图标和数据对不上，先运行 python -X utf8 tools/icons.py'); process.exit(1); }
rmSync('public/engine', { recursive: true, force: true });
mkdirSync('public/data', { recursive: true });
for (const f of ['rlvl.tsv', 'level_adjust.tsv', 'recipes.tsv', 'items.tsv', 'consumables.tsv', 'action_ids.tsv', 'action_icons.tsv', 'actions.tsv', 'condition_odds.tsv', 'version.json']) cpSync('engine/data/' + f, 'public/data/' + f);
// 网页用不到的表只留表头，引擎照样能读
for (const f of ['suite.tsv', 'missions.tsv']) writeFileSync('public/data/' + f, readFileSync('engine/data/' + f, 'utf8').split('\n')[0] + '\n');
// 太低级的装备没人禁断，不带
cpSync('engine/data/materia.tsv', 'public/data/materia.tsv');
const [head, ...gear] = readFileSync('engine/data/gear.tsv', 'utf8').trimEnd().split('\n'), at = head.trimEnd().split('\t').indexOf('level'), level = l => +l.split('\t')[at];
writeFileSync('public/data/gear.tsv', [head, ...gear.filter(l => level(l) >= 50)].join('\n') + '\n');
for (const f of ['nq.tsv', 'materia_level.tsv']) cpSync('tools/' + f, 'public/data/' + f);
// 配装攻略是提前算好的，出新配方、新装备后用 tools/guide 重算
cpSync('tools/guide/guide.json', 'public/data/guide.json');
cpSync('engine/data/solver/expert.net', 'public/data/expert.net');
// 文件夹按内容命名：更新后浏览器里还缓存着旧引擎的人，不会新旧混着用
const hash = createHash('sha256');
for (const dir of [fw, 'public/data']) for (const f of readdirSync(dir).sort()) hash.update(f).update(readFileSync(`${dir}/${f}`));
cpSync(fw, 'public/engine/' + hash.digest('hex').slice(0, 10), { recursive: true });
