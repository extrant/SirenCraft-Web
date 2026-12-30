// 把编译好的引擎和游戏数据放进 public/，两者都不进库
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
const fw = 'wasm/dist/wwwroot/_framework';
if (!existsSync(fw + '/dotnet.native.wasm')) { console.error('还没有编译引擎，先运行 npm run engine'); process.exit(1); }
rmSync('public/engine', { recursive: true, force: true });
mkdirSync('public/data', { recursive: true });
for (const f of ['rlvl.tsv', 'level_adjust.tsv', 'recipes.tsv', 'items.tsv', 'consumables.tsv', 'action_ids.tsv', 'action_icons.tsv', 'actions.tsv', 'condition_odds.tsv', 'version.json']) cpSync('engine/data/' + f, 'public/data/' + f);
// 网页用不到的表只留表头，引擎照样能读
for (const f of ['gear.tsv', 'materia.tsv', 'suite.tsv', 'missions.tsv']) writeFileSync('public/data/' + f, readFileSync('engine/data/' + f, 'utf8').split('\n')[0] + '\n');
cpSync('engine/data/solver/expert.net', 'public/data/expert.net');
// 文件夹按内容命名：更新后浏览器里还缓存着旧引擎的人，不会新旧混着用
const hash = createHash('sha256');
for (const dir of [fw, 'public/data']) for (const f of readdirSync(dir).sort()) hash.update(f).update(readFileSync(`${dir}/${f}`));
cpSync(fw, 'public/engine/' + hash.digest('hex').slice(0, 10), { recursive: true });
