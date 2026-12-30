// 在 Node 里跑同一份 wasm：确认能用、量速度。用法：node tests/engine.mjs [wasm 目录] [data 目录]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const fw = resolve(process.argv[2] ?? 'wasm/dist/wwwroot/_framework'), data = resolve(process.argv[3] ?? 'engine/data');
let t = performance.now();
const { dotnet } = await import(pathToFileURL(fw + '/dotnet.js'));
const rt = await dotnet.create();
const x = (await rt.getAssemblyExports('SirenCraft.Web')).Bridge;
console.log('运行时', (performance.now() - t).toFixed(0), 'ms');
t = performance.now();
for (const f of ['rlvl.tsv', 'level_adjust.tsv', 'recipes.tsv', 'missions.tsv', 'consumables.tsv', 'gear.tsv', 'materia.tsv', 'actions.tsv', 'action_ids.tsv', 'action_icons.tsv', 'suite.tsv', 'condition_odds.tsv', 'solver/expert.net']) x.Put(f, readFileSync(data + '/' + f));
x.Start();
console.log('读数据', (performance.now() - t).toFixed(0), 'ms');
const call = (f, ...a) => { const s = performance.now(); const r = JSON.parse(x[f](...a.map(v => typeof v === 'object' && v ? JSON.stringify(v) : v))); return [r, performance.now() - s]; };
const who = { craftsmanship: 5831, control: 5596, cp: 791, level: 100, specialist: true, recipe: 38253 };
const [info, a] = call('Describe', who); console.log('Describe', a.toFixed(1), JSON.stringify(info).slice(0, 300));
for (let i = 0; i < 4; i++) { const [l, b] = call('Look', who, info.start); if (i == 3) console.log('Look', b.toFixed(1), l.best, l.win, l.evals.slice(0, 4)); }
const [mv] = call('Play', who, info.start, 'Reflect', true, 'Normal', -1, -1); console.log('Play', mv.state, mv.outcome);
for (let i = 0; i < 3; i++) { const [l, b] = call('Look', who, mv.state); const [br, c] = call('Branches', who, mv.state, l.best); console.log('Look', b.toFixed(1), l.best, l.win.toFixed(3), 'Branches', c.toFixed(1), br.length); }
const [tr, c] = call('Try', who, '', '', 20, 1); console.log('Try 20 局', c.toFixed(0), 'ms', tr);
for (const id of [35829, 38282, 37470]) { const [m, d] = call('Macro', { ...who, specialist: false, craftsmanship: 5811, control: 5576, cp: 776, recipe: id }, 400, 60, true, () => { }); console.log('Macro', id, d.toFixed(0), 'ms', m.quality, '保底', m.worst, m.reached, m.actions.length, m.seconds); }
process.exit(0);
