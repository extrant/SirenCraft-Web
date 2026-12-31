/* 游戏更新后跑一次，网页用到的数据全部跟上：npm run update
   先更新引擎（引擎仓库的 tools/update.py，跑完推上去），再跑这个。选项写在 -- 后面：
     --engine 提交    用引擎的哪个提交，默认 origin/main；写 here 就用 engine/ 里现成的，不动它
     --items 文件     解包的 Item.csv，默认按引擎数据的版本自己下载
     --threads 数     重算攻略用几个线程，默认留 4 个
     --guide          数据没变也重算攻略
   依次：换引擎 → 物品表 → NQ 数值和魔晶石品级 → 等级属性 → 技能表和图标 → 配装攻略 → 编译 → 自测 → 列出变化。
   哪一步不对就停下。只改本地文件，不提交、不推送。报告在 .update/报告.md */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { build } from './skills.mjs';

const arg = (name, usual) => { const i = process.argv.indexOf('--' + name); return i < 0 ? usual : process.argv[i + 1]; };
const threads = +arg('threads', Math.max(2, availableParallelism() - 4)), started = Date.now(), since = () => `${Math.round((Date.now() - started) / 1000)} 秒`;
const own = resolve('.dotnet/sdk', process.platform === 'win32' ? 'dotnet.exe' : 'dotnet'), dotnet = existsSync(own) ? own : 'dotnet';
const env = { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', ...(existsSync(own) && { DOTNET_ROOT: resolve('.dotnet/sdk') }) };
const python = process.platform === 'win32' ? 'python' : 'python3';
mkdirSync('.update', { recursive: true });
const report = [], say = (t = '') => { console.log(t); report.push(t); writeFileSync('.update/报告.md', report.join('\n') + '\n'); };
class Stop extends Error {}
const run = (command, args, more = {}) => new Promise((ok, no) => {
  const p = spawn(command, args, { env: { ...env, ...more } }); let out = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('error', no); p.on('close', code => code ? no(new Stop(`${[command, ...args].join(' ').slice(0, 160)} 没跑成：\n${out.trim().split('\n').slice(-12).join('\n')}`)) : ok(out));
});
const git = (...a) => { const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status) throw new Stop(`git ${a.join(' ')} 没跑成：${r.stderr.trim()}`); return r.stdout; };
const maybe = f => { try { return f(); } catch { return undefined; } };
const table = text => { const [head, ...rows] = text.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/).map(l => l.split('\t')); return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]]))); };
const now = f => table(readFileSync('engine/data/' + f, 'utf8'));
const hash = files => { const h = createHash('sha256'); for (const f of files) h.update(f).update(readFileSync(f).toString('latin1').replace(/\r\n/g, '\n')); return h.digest('hex').slice(0, 16); };
const under = (dir, end) => readdirSync(dir, { recursive: true }).map(f => `${dir}/${f}`.replaceAll('\\', '/')).filter(f => end.test(f) && !/\/(obj|bin)\//.test(f)).sort();

async function get(url) {
  for (let i = 0; ; i++) try {
    const r = await fetch(url, { headers: { 'User-Agent': 'data-updater' } });
    if (!r.ok) throw new Error(r.status);
    return Buffer.from(await r.arrayBuffer());
  } catch (e) { if (i === 3) throw new Stop(`下载失败：${url}（${e.message}）`); await new Promise(ok => setTimeout(ok, 2000 * (i + 1))); }
}
/** 引擎的数据是从哪个提交导出的，物品表就用哪个提交的，按 git 的校验值核对 */
async function items(version) {
  const given = arg('items'); if (given) return given;
  const file = `.update/Item-${version.commit.slice(0, 10)}.csv`, api = `https://api.github.com/repos/${version.source}/git/trees/${version.commit}`;
  const want = JSON.parse(await get(api)).tree.find(x => x.path === 'Item.csv')?.sha, sum = b => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
  if (!want) throw new Stop('数据仓库里没有 Item.csv，可能改名了');
  if (!existsSync(file) || sum(readFileSync(file)) !== want) { const b = await get(`https://raw.githubusercontent.com/${version.source}/${version.commit}/Item.csv`); if (sum(b) !== want) throw new Stop('Item.csv 下载后内容校验不对'); writeFileSync(file, b); }
  return file;
}

async function main() {
  // 上一次发布时的样子，用来列变化
  const past = f => maybe(() => git('show', 'HEAD:' + f)), was = JSON.parse(past('tools/made.json') ?? '{}'), oldSkills = JSON.parse(past('src/skills.json') ?? '[]'), oldGuide = JSON.parse(past('tools/guide/guide.json') ?? '{"batches":[]}');
  const before = f => { const t = was.engine && maybe(() => git('-C', 'engine', 'show', `${was.engine}:data/${f}`)); return t ? table(t) : []; };

  const ref = arg('engine', 'origin/main');
  if (ref !== 'here') {
    if (!existsSync('engine')) git('clone', '-q', 'https://github.com/extrant/SirenCraft.git', 'engine');
    if (git('-C', 'engine', 'status', '--porcelain').trim()) throw new Stop('engine/ 里有没提交的改动。处理掉再跑；就想用它的话加 --engine here');
    git('-C', 'engine', 'fetch', '-q', 'origin'); git('-C', 'engine', 'checkout', '-q', '--detach', ref);
  }
  const sha = git('-C', 'engine', 'rev-parse', '--short', 'HEAD').trim(), version = JSON.parse(readFileSync('engine/data/version.json', 'utf8'));
  say(`# 网页更新\n\n- 游戏版本：${was.game_version ?? '没记录'} → ${version.game_version}，满级 ${version.top_level}\n- 引擎：${was.engine ?? '没记录'} → ${sha}`);

  const item = await items(version);
  say('- ' + (await run('node', ['tools/gear.mjs', item])).trim());
  for (const p of ['lab', 'tools/guide']) await run(dotnet, ['build', p, '-c', 'Release', '-v', 'q', '--nologo']);
  await run(dotnet, ['lab/bin/Release/net10.0/Lab.dll', 'levels', 'engine/data', 'public/data/levels.json']);
  const skills = build();
  say('- ' + (await run(python, ['-X', 'utf8', 'tools/icons.py'])).trim());

  // 攻略要算几分钟：用到的数据和算法都没变就不重算
  const guideFrom = hash([...under('engine/src', /\.cs$/), ...['recipes', 'rlvl', 'level_adjust', 'gear', 'materia', 'consumables', 'actions', 'action_effects', 'condition_odds'].map(f => `engine/data/${f}.tsv`), 'engine/data/solver/expert.net', 'tools/materia_level.tsv', ...under('tools/guide', /\.cs$/), 'wasm/MeldPlan.cs', 'wasm/GearRange.cs']);
  const made = maybe(() => JSON.parse(readFileSync('tools/made.json', 'utf8'))) ?? {}, again = process.argv.includes('--guide') || made.guide !== guideFrom;
  console.log(again ? `正在编译引擎、重算攻略，大约 5～10 分钟（已用 ${since()}）` : '攻略用到的东西都没变，不重算；正在编译引擎');
  const jobs = await Promise.allSettled([run('node', ['tools/engine.mjs']), again && run(dotnet, ['tools/guide/bin/Release/net10.0/guide.dll', 'engine/data', item, '.update/guide.json', threads])]);
  for (const j of jobs) if (j.status === 'rejected') throw j.reason;
  if (again) writeFileSync('tools/guide/guide.json', readFileSync('.update/guide.json'));
  writeFileSync('tools/made.json', JSON.stringify({ game_version: version.game_version, engine: sha, guide: guideFrom }, null, 2) + '\n');
  say(`- 攻略：${again ? '重算好了' : '没变，沿用'}`);

  await run('node', ['tools/assets.mjs']);
  const tests = await Promise.allSettled([1, 2, 3, 4].map(n => run('node', ['tests/engine.mjs'], { PART: `${n}` }))), bad = tests.filter(t => t.status === 'rejected');
  await run('node', ['node_modules/typescript/bin/tsc', '--noEmit']); await run('node', ['node_modules/vite/bin/vite.js', 'build']);
  say(`- 自测：${bad.length ? `**${bad.length} 组没过**` : '全过'}；网页能编译`);
  for (const b of bad) say('```\n' + b.reason.message + '\n```');

  // 变化
  const guide = JSON.parse(readFileSync('tools/guide/guide.json', 'utf8')), check = [], change = [], names = l => l.length > 8 ? `${l.slice(0, 8).join('、')} 等 ${l.length} 个` : l.join('、');
  const had = new Map(oldSkills.map(s => [s.id, s]));
  const fresh = skills.filter(s => !s.gone && (!had.has(s.id) || had.get(s.id).gone));
  if (had.size && fresh.length) { change.push(`新技能：${fresh.map(s => `${s.name}（${s.level} 级，归到${s.group}）`).join('、')}`); check.push('新技能的分类和图标对不对，在“算宏”和“实时求解”里看一眼'); }
  const gone = skills.filter(s => s.gone && had.has(s.id) && !had.get(s.id).gone); if (gone.length) change.push(`没有了的技能：${gone.map(s => s.name).join('、')}`);
  for (const s of skills) { const o = had.get(s.id); if (o && !s.gone && !o.gone && (o.name !== s.name || o.level !== s.level || o.group !== s.group)) change.push(`${o.name}：${[o.name !== s.name && `改名${s.name}`, o.level !== s.level && `${o.level} → ${s.level} 级`, o.group !== s.group && `${o.group} → ${s.group}`].filter(Boolean).join('，')}`); }
  const added = (f, key) => { const o = new Set(before(f).map(r => r[key])); return o.size ? now(f).filter(r => !o.has(r[key])) : []; };
  const recipes = added('recipes.tsv', 'id'), gear = added('gear.tsv', 'item').filter(g => g.overmeld === '1'), stones = added('materia.tsv', 'item');
  if (recipes.length) change.push(`新配方 ${recipes.length} 个，其中高难 ${recipes.filter(r => r.expert === '1').length} 个`);
  if (gear.length) change.push(`能禁断的新装备 ${gear.length} 件，最高品级 ${Math.max(...gear.map(g => +g.ilvl))}`);
  const levelOf = new Map(table(readFileSync('tools/materia_level.tsv', 'utf8')).map(r => [r.item, r.level]));
  if (stones.length) {
    change.push(`新魔晶石：${stones.map(m => `${m.name} +${m.value}（装备品级 ${levelOf.get(m.item)} 起能镶）`).join('、')}`);
    check.push(`新魔晶石的禁断成功率。客户端里没有这张表，现在按老规律估：单数级 17 / 10 / 7 / 5%，双数级只有第一个禁断孔 17%。和实测不一样就改 wasm/MeldPlan.cs 的 Chance，再跑一遍`);
  }
  if (oldGuide.food && (oldGuide.food !== guide.food || oldGuide.potion !== guide.potion)) change.push(`攻略用的食药：${oldGuide.food} + ${oldGuide.potion} → ${guide.food} + ${guide.potion}`);
  if (guide.wear < version.top_level) change.push(`${version.top_level} 级还没有带开工门槛的配方，攻略先列 ${guide.wear} 级的；做新配方用“当前配方”`);
  const key = b => `${b.level}|${b.craftsmanship}|${b.control}`, seen = new Map(oldGuide.batches.map(b => [key(b), b]));
  for (const b of guide.batches) {
    const o = seen.get(key(b)), line = t => `${t.name} ${t.craftsmanship}/${t.control}/${t.cp}，${t.stones} 颗`;
    if (!o) change.push(`攻略新增 ${b.level} 这批（门槛 ${b.craftsmanship}/${b.control}）：${b.tiers.map(line).join('；')}`);
    else { const d = b.tiers.filter((t, i) => !o.tiers[i] || line(o.tiers[i]) !== line(t)); if (d.length) change.push(`攻略 ${b.level} 这批变了：${d.map(line).join('；')}`); }
  }
  const left = oldGuide.batches.filter(o => !guide.batches.some(b => key(b) === key(o))); if (left.length) change.push(`攻略不再列的：${left.map(b => b.level).join('、')}`);
  say(`\n## 变化\n\n${change.map(c => '- ' + c).join('\n') || '- 和上次发布的一样'}`);
  if (change.length) check.push('写更新公告 src/news.tsx');
  say(`\n## 要人看一眼的\n\n${check.map(c => '- ' + c).join('\n') || '- 没有'}`);
  say(`\n用时 ${since()}。没有提交，也没有推送；npm run dev 可以先在本地看。`);
  if (bad.length) process.exitCode = 1;
}
main().catch(e => { say(`\n**停下了**：${e.message}`); process.exitCode = 1; });
