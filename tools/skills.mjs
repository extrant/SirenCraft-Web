// 技能表 src/skills.json：名字、等级、等待秒数、分类都从引擎源码和游戏数据里来，顺序和引擎的 CraftAction 一致。
// npm run assets 每次都会重做一遍，不用手改。数据里没有的技能标成 gone，名字和分类沿用上一次的，旧的分享链接和记录还认得出
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const table = f => { const [head, ...rows] = readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/).map(l => l.split('\t')); return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]]))); };

export function build(engine = 'engine', file = 'src/skills.json') {
  const source = readFileSync(engine + '/src/SirenCraft.Core/ActionInfo.cs', 'utf8');
  const known = [...source.matchAll(/^\s+new\(CraftAction\.(\w+), (\d+), ([^)]+)\)/gm)].map(m => ({ id: m[1], game: m[2], traits: m[3].split('|').map(t => t.trim()) }));
  if (known.length < 38) throw new Error(`引擎的技能表只读出 ${known.length} 个，ActionInfo.cs 的写法变了，要改 tools/skills.mjs`);
  const was = new Map((existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []).map(s => [s.id, s]));
  const actions = new Map(table(engine + '/data/actions.tsv').map(r => [r.id, r])), effects = new Map(table(engine + '/data/action_effects.tsv').map(r => [r.id, r]));
  // 推进展和加品质都有的算推进展；增益里说到耐久的算保耐久
  const group = e => e.progress ? '推进展' : e.quality ? '加品质' : e.restore_durability || e.text.includes('耐久') ? '保耐久' : e.turns ? '增益' : '其他';
  const out = known.map(({ id, game, traits }) => {
    const a = actions.get(game), e = effects.get(game), old = was.get(id), mission = traits.includes('M');
    const kind = mission ? { kind: 'mission' } : traits.includes('S') ? { kind: 'specialist' } : {}, wait = traits.includes('L') ? 3 : 2;
    if (!a || !e) return { id, name: old?.name ?? id, level: old?.level ?? 0, wait, group: old?.group ?? '其他', ...kind, gone: true };
    return { id, name: a.name, level: mission ? 0 : +a.level, wait, group: mission ? '其他' : group(e), ...kind };
  });
  const text = '[\n' + out.map(s => '  ' + JSON.stringify(s)).join(',\n') + '\n]\n';
  if (!existsSync(file) || readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== text) writeFileSync(file, text);
  return out;
}
