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
for (const f of ['nq.tsv', 'materia_level.tsv']) x.Put(f, readFileSync('tools/' + f));
x.Start();
console.log('读数据', (performance.now() - t).toFixed(0), 'ms');
const call = (f, ...a) => { const s = performance.now(); const r = JSON.parse(x[f](...a.map(v => typeof v === 'object' && v ? JSON.stringify(v) : v))); return [r, performance.now() - s]; };
// 各段互不相干，可以分开同时跑：PART=1 node tests/engine.mjs
const on = n => !process.env.PART || +process.env.PART === n;
// 满级和攻略按几级装备算的都从数据里读，新版本不用改这里
const full = JSON.parse(readFileSync(`${data}/version.json`, 'utf8')).top_level, guide = JSON.parse(readFileSync('tools/guide/guide.json', 'utf8')), top = guide.batches[0], wearing = guide.wear ?? full;
const who = { craftsmanship: 5831, control: 5596, cp: 791, level: full, specialist: true, recipe: 38253 };
const [info, a] = call('Describe', who); console.log('Describe', a.toFixed(1), JSON.stringify(info).slice(0, 300));
for (let i = 0; i < 4; i++) { const [l, b] = call('Look', who, info.start); if (i == 3) console.log('Look', b.toFixed(1), l.best, l.win, l.evals.slice(0, 4)); }
const [mv] = call('Play', who, info.start, 'Reflect', true, 'Normal', -1, -1); console.log('Play', mv.state, mv.outcome);
for (let i = 0; i < 3; i++) { const [l, b] = call('Look', who, mv.state); const [br, c] = call('Branches', who, mv.state, l.best); console.log('Look', b.toFixed(1), l.best, l.win.toFixed(3), 'Branches', c.toFixed(1), br.length); }
const [tr, c] = call('Try', who, '', '', 20, 1); console.log('Try 20 局', c.toFixed(0), 'ms', tr);
for (const id of [35829, 38282, 37470]) { const [m, d] = call('Macro', { ...who, specialist: false, craftsmanship: 5811, control: 5576, cp: 776, recipe: id }, 400, 60, true, () => { }); console.log('Macro', id, d.toFixed(0), 'ms', m.quality, '保底', m.worst, m.reached, m.actions.length, m.seconds); }
// 没到目标的宏：按给出的 HQ 素材填初期品质，同一条宏就该达标；少 1 点初期品质要的 HQ 不会更少
if (on(1)) {
  // 新技能更强时这套属性可能就做满了，那就减到做不满为止
  let s = { ...who, recipe: 38282 }, m; const [i] = call('Describe', s);
  while (([m] = call('Macro', s, 400, 60, false, () => { }), m.reached) && s.cp > 300) s = { ...s, control: Math.round(s.control * 0.95), cp: Math.round(s.cp * 0.95) };
  const need = i.goal - m.quality, [p] = call('Hq', s, need), [none] = call('Hq', { ...who, recipe: 38252 }, 1);
  const [after] = call('Worst', { ...s, initialQuality: p.quality }, m.actions);
  let st = call('Describe', { ...s, initialQuality: p.quality })[0].start;
  for (const a of m.actions) st = call('Play', { ...s, initialQuality: p.quality }, st, a, true, 'Normal', -1, -1)[0].state;
  console.log('Hq 38282 宏', m.quality, '/', i.goal, '差', need, '放', JSON.stringify(p), '填好后同一条宏', st.quality, '最坏', after, '；38252', JSON.stringify(none));
  if (m.reached || !p.quality || p.quality < need || st.quality < i.goal || none.full || none.quality) { console.error('最少 HQ 素材不对'); process.exit(1); }
}
// 操练台抽球色：90 级以上普通配方，通常之后出高品质应在 12% 左右；自己填了概率就按填的；求解的假设不受影响
if (on(2)) {
  const count = s => { const start = call('Describe', s)[0].start; let good = 0, top = 0; const n = 20000; for (let k = 0; k < n; k++) { const c = call('Play', s, start, 'Observe', true, 'Normal', 0.5, (k + 0.5) / n)[0].state.condition; good += c === 'Good'; top += c === 'Excellent'; } return [good / n, top / n]; };
  const base = { ...who, recipe: 38282 }, [g, t] = count(base), [g2] = count({ ...base, goodChance: 0.25 }), [g3] = count({ ...who, recipe: 38253 });
  const odds = call('Describe', base)[0].odds;
  console.log('抽球色 38282 高品质', g, '最高品质', t, '填 25% 时', g2, '；高难 38253 高品质', g3, '；说明里的概率', odds.slice(0, 4));
  if (Math.abs(g - 0.12) > 0.002 || Math.abs(t - 0.0192) > 0.002 || Math.abs(g2 - 0.25) > 0.002 || Math.abs(odds[1] - 0.12) > 1e-9) { console.error('抽球色的概率不对'); process.exit(1); }
}
// 反推属性：不够时三项一起加能找到够的；换食药给的总数和“描述”用的是同一套算法；开工要求不够时从开工要求算起
if (on(3)) {
  let panel = { craftsmanship: 5100, control: 4700, cp: 620 }, s = { ...who, specialist: false, recipe: 36988, ...panel }, news = 0; const go = (q, part, w = 0.95) => call('Need', q, w, part, panel, '', '', () => { news++; });
  // 新技能更强时这套属性可能就够了，那就减到不够为止
  let [now, a] = go(s, 'Now');
  while (now.enough && panel.cp > 300) { panel = { craftsmanship: panel.craftsmanship, control: Math.round(panel.control * 0.95), cp: Math.round(panel.cp * 0.95) }; s = { ...s, ...panel }; [now, a] = go(s, 'Now'); }
  const [all, b] = go(s, 'All'), [food, c] = go(s, 'Food');
  console.log('反推 36988 现在', now.rate, a.toFixed(0), 'ms；一起加', all.to, all.rate, b.toFixed(0), 'ms；食药', food.foods, c.toFixed(0), 'ms；进度', news, '次');
  // 只给镶得出来的数：三项一起往上抬，抬到镶不出为止，就是全禁断。这时单加哪项都没多少余地；不满级不查
  const [[{ most }]] = call('Melds', 0, 0, [{ craftsmanship: 99999, control: 99999, cp: 9999 }], [], []), part = f => ({ craftsmanship: Math.floor(most.craftsmanship * f), control: Math.floor(most.control * f), cp: Math.floor(most.cp * f) });
  let lo = 0.5, hi = 1; for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (call('Melds', 0, 0, [part(m)], [], [])[0][0].pieces.length) lo = m; else hi = m; }
  const own = part(lo), maxed = { ...who, specialist: false, recipe: 38282, ...own };
  const at = (q, part) => call('Need', q, 0.99, part, own, '', '', () => { })[0], room = ['Craftsmanship', 'Control', 'CP'].map(k => at(maxed, k)), young = at({ ...maxed, level: full - 1 }, 'CP');
  console.log('全禁断', own, '再加', room.map(r => [r.to, r.rate, r.capped, r.tool]), full - 1, '级', young.checked, young.to);
  if (!room.every(r => r.checked && (r.capped || r.enough) && (!r.to || Object.keys(most).every(k => r.to[k] <= most[k]))) || young.checked || !all.checked) { console.error('配装检查不对'); process.exit(1); }
  // 配装：攻略里每一档都镶得出、一档比一档贵，逐颗复算和报的一致；不想用的魔晶石不能出现；配不出来的要说配不出来
  const W = wearing === full ? 0 : wearing, [sets, setMs] = call('Melds', 0, W, top.tiers, [], []);
  console.log('配装', top.level, sets.map((x, i) => `${top.tiers[i].name} ${Object.values(x.stats).join('/')} ${x.count.toFixed(0)} 颗`).join('，'), setMs.toFixed(0) + 'ms');
  const row = readFileSync(`${data}/gear.tsv`, 'utf8').trimEnd().split(/\r?\n/).map(l => l.split('\t')), col = n => row[0].indexOf(n);
  const costly = sets.at(-1).pieces.flatMap(p => p.melds).sort((x, y) => y.grade - x.grade)[0].item, [fewer] = call('Melds', 0, W, top.tiers.slice(0, 1), [costly], []);
  // 自己指定装备：指定的要用上；全指定成自动配的那套，颗数不变；换差的不会更省；全穿低品级的要说镶不出来、差哪项
  const [wear] = call('Wear', 0), worst = place => wear.filter(w => w.slot === place && w.overmeld && !w.nq && w.level === wearing).at(-1).item, last = sets.length - 1, line = top.tiers[1];
  const put = [wear.find(w => w.slot === 1 && !w.overmeld && !w.nq && w.level <= wearing).item, 0, 0, wear.find(w => w.slot === 4 && w.overmeld && !w.nq && w.level === wearing && w.itemLevel < sets[1].pieces[3].level)?.item ?? 0, 0, 0, 0, wear.find(w => w.slot === 9 && !w.overmeld && w.sockets && !w.nq && w.level === wearing)?.item ?? 0, 0, 0, 0, worst(12)];
  const [[mixed]] = call('Melds', 0, W, [line], [], put.map(item => ({ item }))), [[armour]] = call('Melds', 0, W, [line], [], put.map((item, k) => ({ item: k ? item : 0 }))), [same] = call('Melds', 0, W, [line], [], sets[1].pieces.map(({ item }) => ({ item }))), [[poor]] = call('Melds', 0, W, [line], [], [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 12].map(v => ({ item: worst(v) })));
  console.log('自己选装备', mixed.pieces.map(p => `${p.name} ${p.level}`).join('、'), mixed.count.toFixed(0), '颗；不换工具', armour.count.toFixed(0), '颗；和自动的一样', same[0].count.toFixed(1), sets[1].count.toFixed(1), '；全穿低的最多', JSON.stringify(poor.most));
  if ((mixed.pieces.length ? put.some((v, k) => v && mixed.pieces[k].item !== v) : !mixed.most) || Math.abs(same[0].count - sets[1].count) > 0.01 || armour.count && armour.count < sets[1].count || (poor.pieces.length ? poor.count < sets[1].count - 0.01 : !poor.most) || last < 1) { console.error('自己选装备不对'); process.exit(1); }
  for (const [i, x] of [...sets.entries(), [0, fewer[0]], ...(mixed.pieces.length ? [[1, mixed]] : []), ...(armour.pieces.length ? [[1, armour]] : [])]) {
    const sum = [0, 0, 180];
    for (const p of x.pieces) {
      const g = row.find(l => +l[col('item')] === p.item), names = ['craft', 'control', 'cp'];
      names.forEach((n, i) => { sum[i] += Math.max(+g[col(n)], Math.min(+g[col(n + '_cap')], +g[col(n)] + p.melds.filter(m => m.stat === n).reduce((v, m) => v + m.value, 0))); });
      if (p.melds.some((m, i) => (m.chance === 1) !== (i < +g[col('sockets')]) || (m.grade > 5 && m.grade % 2 === 0 && i > +g[col('sockets')]))) { console.error('镶法不合规则', p); process.exit(1); }
    }
    const t = top.tiers[i];
    if (sum.join() !== Object.values(x.stats).join() || x.pieces.length !== 12 || sum[0] < t.craftsmanship || sum[1] < t.control || sum[2] < t.cp || x.pieces.reduce((v, p) => v + p.stats.craftsmanship, 0) !== sum[0]) { console.error('配装数值不对', t.name, sum, x.stats); process.exit(1); }
  }
  if (sets.some((x, i) => i && x.count <= sets[i - 1].count) || fewer[0].pieces.some(p => p.melds.some(m => m.item === costly)) || call('Melds', 0, W, [{ craftsmanship: 99999, control: 99999, cp: 700 }], [], [])[0][0].pieces.length) { console.error('分档不对'); process.exit(1); }
  // 旧等级的装备：只用穿得上的，魔晶石不能比装备品级高；NQ 数值低、成功率也低，不会更省；自己填的数值照填的算
  const stone = new Map(readFileSync('tools/materia_level.tsv', 'utf8').trimEnd().split('\n').slice(1).map(l => l.split('\t').map(Number))), old = { craftsmanship: 4000, control: 3850, cp: 600 };
  const [[l90], l90ms] = call('Melds', 0, 90, [old], [], []), nqBody = wear.find(w => w.nq && w.item === l90.pieces[3].item + 1e6), hqBody = wear.find(w => w.item === l90.pieces[3].item), only = (k, v) => l90.pieces.map((_, i) => i === k ? v : { item: 0 });
  const [[white]] = call('Melds', 0, 90, [old], [], only(3, { item: nqBody.item })), filled = { item: -1, stats: hqBody.stats, cap: hqBody.cap, itemLevel: hqBody.itemLevel, sockets: hqBody.sockets, overmeld: true }, [[typed]] = call('Melds', 0, 90, [old], [], only(3, filled)), [[done]] = call('Melds', 0, 90, [old], [], only(3, { item: -1, stats: { craftsmanship: 2000, control: 900, cp: 20 }, cap: { craftsmanship: 0, control: 0, cp: 0 } }));
  console.log('90 级装备', Object.values(l90.stats).join('/'), l90.count.toFixed(0), '颗，最高镶', Math.max(...l90.pieces.flatMap(p => p.melds).map(m => m.grade)), '级', l90ms.toFixed(0) + 'ms；上衣换 NQ', white.count.toFixed(0), '颗；自己填同样的数值', typed.count.toFixed(0), '颗；填一件镶好的', done.count.toFixed(0), '颗');
  const levelOf = new Map(wear.map(w => [w.item, w]));
  if (l90.pieces.some(p => levelOf.get(p.item).level > 90 || p.melds.some(m => stone.get(m.item) > levelOf.get(p.item).itemLevel)) || !(white.count >= l90.count) || white.pieces[3].item !== nqBody.item || hqBody.stats.craftsmanship <= nqBody.stats.craftsmanship || typed.pieces[3].item !== -1 || Math.abs(typed.count - l90.count) > 0.01 || done.pieces[3].melds.length || done.pieces[3].stats.craftsmanship !== 2000 || !(done.count < l90.count)) { console.error('旧等级装备、NQ 或自己填的不对'); process.exit(1); }
  // 旧满级搓新等级：90 级的人穿 90 级装备做 91～95 级的配方
  const rlvl = readFileSync(`${data}/rlvl.tsv`, 'utf8').trimEnd().split(/\r?\n/).map(l => l.split('\t')), lv = rlvl[0].indexOf('level'), book = readFileSync(`${data}/recipes.tsv`, 'utf8').trimEnd().split(/\r?\n/).map(l => l.split('\t')), rc = n => book[0].indexOf(n);
  const late = [98, 99, 100].map(l => +book.find(b => rlvl.find(x => x[0] === b[rc('rlvl')])?.[lv] === String(l) && b[rc('can_hq')] === '1' && b[rc('expert')] === '0' && b[rc('required_craftsmanship')] === '0')[0]);
  for (const recipe of [5586, 5597, 5660, 5604, ...late]) {
    const [bare] = call('Melds', 0, 90, [{ craftsmanship: 1, control: 1, cp: 1 }], [], [])[0], q = { ...who, level: 90, specialist: false, recipe, ...bare.stats }, [n] = call('Need', q, 0.95, 'Now', bare.stats, '', '', () => { }), [a, ms] = n.enough ? [n, 0] : call('Need', q, 0.95, 'All', bare.stats, '', '', () => { });
    const [[plan]] = a.to ? call('Melds', 0, 90, [a.to], [], []) : [[{ pieces: [], count: 0 }]];
    if (bare.count) { console.error('没有要求也让镶', bare.count); process.exit(1); }
    console.log('90 级做', recipe, '不镶', Object.values(bare.stats).join('/'), n.rate.toFixed(3), n.enough ? '够了' : a.enough ? `要 ${Object.values(a.to).join('/')}，${plan.pieces.length ? plan.count.toFixed(0) + ' 颗' : '镶不出'}` : '加属性也不够', ms.toFixed(0) + 'ms');
  }
  const [low] = go({ ...s, recipe: 38253, craftsmanship: 100 }, 'Now');
  console.log('开工要求', low.from, low.rate);
  if (now.enough || !all.enough || all.rate < 0.95 || all.to.control <= panel.control || !food.foods.length || food.foods.some(f => f.enough !== f.rate >= 0.95) || !news || low.from.craftsmanship <= 100 || !go(s, 'Nope')[0].error) { console.error('反推属性不对'); process.exit(1); }
}
if (on(4)) {
  // 攻略里每条宏都走一遍：做得完，要满品质的满品质
  const eat = readFileSync(`${data}/consumables.tsv`, 'utf8').trimEnd().split(/\r?\n/).slice(1).map(l => l.split('\t')), meals = [[], [[guide.food, '0']], [[guide.food, '1']], [[guide.food, '1'], [guide.potion, '1']]];
  let played = 0;
  for (const b of guide.batches) for (const t of b.tiers) for (const u of t.uses) {
    const total = { craftsmanship: t.craftsmanship, control: t.control, cp: t.cp };
    for (const [name, hq] of meals[u.meal]) { const f = eat.find(l => l[1] === name && l[2] === hq); ['craftsmanship', 'control', 'cp'].forEach((k, i) => { total[k] += Math.min(+f[6 + 2 * i], Math.floor(t[k] * +f[5 + 2 * i] / 100)); }); }
    const at = { ...who, level: wearing, specialist: false, ...total, recipe: u.recipe, initialQuality: u.start }, [about] = call('Describe', at);
    let st = about.start;
    for (const a of u.actions) st = call('Play', at, st, a, true, 'Normal', -1, -1)[0].state;
    if (st.progress < about.maxProgress || (u.kind !== 'quick' && st.quality < about.goal) || about.problems.length || u.most < t.craftsmanship) { console.error('攻略里的宏不对', b.level, t.name, u.title, st, about.problems); process.exit(1); }
    played++;
  }
  console.log('攻略', guide.batches.map(b => `${b.level} ${b.tiers.length} 档`).join('，'), `${played} 条宏都走得通`);
  // 宏的适用范围：边上还能用，再过一点就不能用
  const base = { ...who, level: wearing, specialist: false, recipe: top.tiers[0].uses.find(u => u.kind === 'gear').recipe, craftsmanship: top.craftsmanship, control: top.control, cp: 649, initialQuality: 8000 }, plan = call('Macro', base, 400, 60, false, () => { })[0], [reach, reachMs] = call('Range', base, plan.actions, false, '', '');
  const still = x => { const r = call('Range', { ...base, ...x }, plan.actions, false, '', '')[0], t = call('Try', { ...base, ...x, goodChance: 0.0001 }, plan.actions, '', 20, 1)[0]; return !!r && t.made >= 19; };
  console.log('宏的范围', plan.actions.length, '步', reach, reachMs.toFixed(0) + 'ms');
  if (!reach || reach.same < 50 || reach.craftsmanship < top.craftsmanship || reach.cp > 649 || !reach.most || !still({ craftsmanship: reach.most }) || still({ craftsmanship: reach.most + 1 }) || still({ cp: reach.cp - 1 })) { console.error('宏的范围不对'); process.exit(1); }
}
process.exit(0);
