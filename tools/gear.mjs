// 从解包的 Item.csv 取出配装要用、引擎数据里没有的两样，新版本解包后重跑一遍。用法：node tools/gear.mjs <Item.csv>
// tools/nq.tsv：NQ 装备的数值，装备表里记的是 HQ；tools/materia_level.tsv：魔晶石的品级，装备品级不低于它才镶得上
import { readFileSync, writeFileSync } from 'node:fs';
function* rows(text) {
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); yield row; row = []; cell = ''; }
    else cell += c;
  }
}
const [head, ...gear] = readFileSync('engine/data/gear.tsv', 'utf8').trimEnd().split(/\r?\n/).map(l => l.split('\t')), own = new Map(gear.map(g => [g[0], Object.fromEntries(head.map((h, i) => [h, g[i]]))]));
const stones = new Set(readFileSync('engine/data/materia.tsv', 'utf8').trimEnd().split(/\r?\n/).slice(1).map(l => l.split('\t')[0]));
const kinds = { 70: 'craft', 71: 'control', 11: 'cp' }, out = [], levels = [];
let at, wrong = 0;
for (const r of rows(readFileSync(process.argv[2], 'utf8'))) {
  if (!at) { if (r.includes('BaseParam[0]')) at = n => r.indexOf(n); continue; }
  if (stones.has(r[0])) levels.push(`${r[0]}\t${r[at('Level{Item}')]}`);
  const g = own.get(r[0]);
  if (g?.hq !== '1') continue;
  const sum = special => { const s = { craft: 0, control: 0, cp: 0 }; for (let i = 0; i < 6; i++) { const k = kinds[r[at(`BaseParam${special}[${i}]`)]]; if (k) s[k] += +r[at(`BaseParamValue${special}[${i}]`)]; } return s; };
  const nq = sum(''), more = sum('{Special}');
  // HQ 就是 NQ 加一份，和装备表对不上说明两边不是同一个版本
  if (Object.keys(nq).some(k => nq[k] + more[k] !== +g[k])) wrong++;
  out.push([r[0], nq.craft, nq.control, nq.cp].join('\t'));
}
if (wrong || levels.length !== stones.size || out.length !== gear.filter(g => g[head.indexOf('hq')] === '1').length) { console.error('和装备表对不上', wrong, out.length); process.exit(1); }
writeFileSync('tools/nq.tsv', ['item\tcraft\tcontrol\tcp', ...out].join('\n') + '\n');
writeFileSync('tools/materia_level.tsv', ['item\tlevel', ...levels].join('\n') + '\n');
console.log(out.length, '件 NQ 装备，', levels.length, '种魔晶石');
