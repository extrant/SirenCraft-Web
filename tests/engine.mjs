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
// 没到目标的宏：按给出的 HQ 素材填初期品质，同一条宏就该达标；少 1 点初期品质要的 HQ 不会更少
{
  const s = { ...who, recipe: 38282 }, [i] = call('Describe', s), [m] = call('Macro', s, 400, 60, false, () => { });
  const need = i.goal - m.quality, [p] = call('Hq', s, need), [none] = call('Hq', { ...who, recipe: 38252 }, 1);
  const [after] = call('Worst', { ...s, initialQuality: p.quality }, m.actions);
  let st = call('Describe', { ...s, initialQuality: p.quality })[0].start;
  for (const a of m.actions) st = call('Play', { ...s, initialQuality: p.quality }, st, a, true, 'Normal', -1, -1)[0].state;
  console.log('Hq 38282 宏', m.quality, '/', i.goal, '差', need, '放', JSON.stringify(p), '填好后同一条宏', st.quality, '最坏', after, '；38252', JSON.stringify(none));
  if (m.reached || !p.quality || p.quality < need || st.quality < i.goal || none.full || none.quality) { console.error('最少 HQ 素材不对'); process.exit(1); }
}
// 操练台抽球色：90 级以上普通配方，通常之后出高品质应在 12% 左右；自己填了概率就按填的；求解的假设不受影响
{
  const count = s => { const start = call('Describe', s)[0].start; let good = 0, top = 0; const n = 20000; for (let k = 0; k < n; k++) { const c = call('Play', s, start, 'Observe', true, 'Normal', 0.5, (k + 0.5) / n)[0].state.condition; good += c === 'Good'; top += c === 'Excellent'; } return [good / n, top / n]; };
  const base = { ...who, recipe: 38282 }, [g, t] = count(base), [g2] = count({ ...base, goodChance: 0.25 }), [g3] = count({ ...who, recipe: 38253 });
  const odds = call('Describe', base)[0].odds;
  console.log('抽球色 38282 高品质', g, '最高品质', t, '填 25% 时', g2, '；高难 38253 高品质', g3, '；说明里的概率', odds.slice(0, 4));
  if (Math.abs(g - 0.12) > 0.002 || Math.abs(t - 0.0192) > 0.002 || Math.abs(g2 - 0.25) > 0.002 || Math.abs(odds[1] - 0.12) > 1e-9) { console.error('抽球色的概率不对'); process.exit(1); }
}
// 反推属性：不够时三项一起加能找到够的；换食药给的总数和“描述”用的是同一套算法；开工要求不够时从开工要求算起
{
  const s = { ...who, specialist: false, recipe: 36988, craftsmanship: 5100, control: 4700, cp: 620 }, panel = { craftsmanship: 5100, control: 4700, cp: 620 };
  let news = 0; const go = (q, part, w = 0.95) => call('Need', q, w, part, panel, '', '', () => { news++; });
  const [now, a] = go(s, 'Now'), [all, b] = go(s, 'All'), [food, c] = go(s, 'Food');
  console.log('反推 36988 现在', now.rate, a.toFixed(0), 'ms；一起加', all.to, all.rate, b.toFixed(0), 'ms；食药', food.foods, c.toFixed(0), 'ms；进度', news, '次');
  const [low] = go({ ...s, recipe: 38253, craftsmanship: 100 }, 'Now');
  console.log('开工要求', low.from, low.rate);
  if (now.enough || !all.enough || all.rate < 0.95 || all.to.control <= 4700 || !food.foods.length || food.foods.some(f => f.enough !== f.rate >= 0.95) || !news || low.from.craftsmanship <= 100 || !go(s, 'Nope')[0].error) { console.error('反推属性不对'); process.exit(1); }
}
process.exit(0);
