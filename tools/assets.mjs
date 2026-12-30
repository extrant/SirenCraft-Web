// 把编译好的引擎和游戏数据放进 public/，两者都不进库
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
const fw = 'wasm/dist/wwwroot/_framework';
if (!existsSync(fw + '/dotnet.native.wasm')) { console.error('还没有编译引擎，先运行 npm run engine'); process.exit(1); }
rmSync('public/engine', { recursive: true, force: true });
cpSync(fw, 'public/engine', { recursive: true });
mkdirSync('public/data', { recursive: true });
for (const f of ['rlvl.tsv', 'level_adjust.tsv', 'recipes.tsv', 'consumables.tsv', 'action_ids.tsv', 'action_icons.tsv', 'actions.tsv', 'condition_odds.tsv', 'version.json']) cpSync('engine/data/' + f, 'public/data/' + f);
// 网页用不到的表只留表头，引擎照样能读
for (const f of ['gear.tsv', 'materia.tsv', 'suite.tsv', 'missions.tsv']) writeFileSync('public/data/' + f, readFileSync('engine/data/' + f, 'utf8').split('\n')[0] + '\n');
cpSync('engine/data/solver/expert.net', 'public/data/expert.net');
