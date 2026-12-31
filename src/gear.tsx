import { effect, computed, signal } from '@preact/signals';
import { foods, recipes, topLevel } from './data';
import { Cancelled, loading, melds, need, stopNeeds, wear } from './engine';
import { macroDefaults, secondsOf, toMacros } from './macrotext';
import { jobs } from './skills';
import * as S from './store';
import type { Guide, GuideBatch, GuideTier, GuideUse, Meld, MeldPiece, MeldSet, NeedPart, Put, Stat, Wear } from './types';
import { Choice, copy, cx, Num, pct } from './ui';

const guide = signal<Guide | null>(null), sets = signal<(MeldSet | undefined)[]>([]), busy = signal(false), error = signal('');
/** 要做的那批，记成装品级；-1 是只看当前配方。穿几级的装备，0 是最高 */
const line = S.saved('gearLine', 0), gearLevel = S.saved('gearLevel', 0), at = S.saved('gearAt', 0), banned = S.saved<{ item: number; name: string }[]>('gearBanned', []);
/** 自己加的属性线 */
type Line = Stat & { name: string };
const lines = S.saved<Line[]>('gearLines', []), mostLines = 6;
const single = computed(() => line.value < 0);
const batch = computed<GuideBatch | undefined>(() => single.value ? undefined : guide.value?.batches.find(b => b.level === line.value) ?? guide.value?.batches[0]);
/** 12 格的叫法，和引擎里的顺序一样 */
const places: [name: string, slot: number][] = [['主手', 1], ['副手', 2], ['头', 3], ['身', 4], ['手', 5], ['腿', 7], ['脚', 8], ['耳', 9], ['颈', 10], ['腕', 11], ['戒指', 12], ['戒指', 12]];
const parts: [keyof Stat, string, string][] = [['craftsmanship', '作业精度', '作业'], ['control', '加工精度', '加工'], ['cp', '制作力', '制作力']];
/** 自己指定的装备。防具首饰各职业通用，主副手按职业分开记 */
const chosen = S.saved<Record<string, number>>('gearWorn', {}), made = S.saved<Record<string, Put>>('gearMade', {}), wears = signal<{ job: number; list: Wear[] }>({ job: -1, list: [] });
const spot = (k: number, job: number) => k < 2 ? `${job}-${k}` : `${k}`;
const worn = computed(() => places.map(([, slot], k) => { const id = chosen.value[spot(k, S.job.value)] ?? 0; return id < 0 && made.value[spot(k, S.job.value)] ? -1 : wears.value.list.some(w => w.item === id && w.slot === slot) ? id : 0; }));
const puts = computed<Put[]>(() => worn.value.map((item, k) => item < 0 ? made.value[spot(k, S.job.value)] : { item }));
const text = (s: Stat) => `${s.craftsmanship} / ${s.control} / ${s.cp}`;
/** 玩家都这么叫：巨匠12 */
const short = (m: { name: string; grade: number }) => m.name.split('魔晶石')[0] + m.grade;
const whole = (n: number) => Math.round(n).toLocaleString();
const reaches = (s: Stat, t: Stat) => s.craftsmanship >= t.craftsmanship && s.control >= t.control && s.cp >= t.cp;

/** 有哪些等级的装备可选：每个等级都得有能禁断的上衣才算一批 */
const levels = computed(() => {
  const all = [...new Set(wears.value.list.filter(w => w.slot === 4 && w.overmeld).map(w => w.level))].sort((a, b) => b - a), can = all.filter(l => l <= S.panel.value.level);
  // 按当前配方配时，穿不上的不列
  return single.value && can.length ? can : all;
});
/** 没选过就穿最高的；做攻略里那几批，穿攻略按的那一级 */
const usual = computed(() => { const w = single.value ? 0 : guide.value?.wear ?? 0; return levels.value.includes(w) ? w : levels.value[0] ?? 0; });
const wearing = computed(() => levels.value.includes(gearLevel.value) ? gearLevel.value : usual.value);

/** 按当前配方反推出来的要求。key 变了就是旧的 */
interface Aim { key: string; busy: boolean; line?: Stat; rate?: number; trying?: Stat; error?: string }
const aim = signal<Aim | null>(null);
const least = computed<Stat>(() => ({ craftsmanship: Math.max(1, S.useCustom.value ? 1 : S.recipe.value?.requiredCraftsmanship ?? 1), control: Math.max(1, S.useCustom.value ? 1 : S.recipe.value?.requiredControl ?? 1), cp: 1 }));
const aimKey = computed(() => JSON.stringify([S.setup.value.recipe, S.setup.value.custom, S.panel.value.level, S.panel.value.specialist, S.food.value, S.potion.value, S.initialQuality.value, S.target.value, wearing.value, puts.value, banned.value.map(b => b.item)]));
const plus = (a: Stat, b: Stat, k = 1): Stat => ({ craftsmanship: a.craftsmanship + k * b.craftsmanship, control: a.control + k * b.control, cp: a.cp + k * b.cp });
/** 吃完要有这么多，身上至少得多少 */
function before(total: Stat): Stat {
  const p = plus(plus(total, total), S.fed(total), -1);
  for (const k of ['craftsmanship', 'control', 'cp'] as const) while (S.fed(p)[k] < total[k]) p[k]++;
  return p;
}
/** 从不镶开始往上加，找到 95% 能做到目标的几条线，挑镶起来最省的 */
async function solve() {
  const key = aimKey.value, setup = S.ready.value, job = S.job.value, no = banned.value.map(m => m.item), put = puts.value, level = wearing.value, extra = S.panel.value.specialist ? S.specialistBonus : { craftsmanship: 0, control: 0, cp: 0 };
  if (!setup) return;
  const mine = () => aim.value?.key === key && aimKey.value === key;
  aim.value = { key, busy: true };
  try {
    const [bare] = await melds(job, level, [least.value], no, put);
    if (!bare.pieces.length) { if (mine()) aim.value = { key, busy: false, line: least.value }; return; }
    const from = { ...setup, ...S.fed(plus(bare.stats, extra)) }, ask = (part: NeedPart) => need(from, 0.95, part, plus(bare.stats, extra), S.food.value, S.potion.value, n => { if (mine()) aim.value = { ...aim.value!, trying: before(n.trying) }; });
    const now = await ask('Now');
    if (now.enough) { if (mine()) aim.value = { key, busy: false, line: bare.stats, rate: now.rate }; return; }
    // 谁先算完先用谁，后面的更省再换
    let cheapest = Infinity;
    await Promise.all((['All', 'Craftsmanship', 'Control', 'CP'] as const).map(async part => {
      const r = await ask(part);
      if (!r.enough || !r.to || !mine()) return;
      const line = plus(before(r.to), extra, -1), [m] = await melds(job, level, [line], no, put), count = m.pieces.length ? m.count : 1e9;
      if (mine() && count < cheapest) { cheapest = count; aim.value = { ...aim.value!, line, rate: r.rate }; }
    }));
    if (mine()) aim.value = cheapest < Infinity ? { ...aim.value!, busy: false } : { key, busy: false, error: '光加属性也到不了 95%。换更好的食药，或者多垫一点 HQ 素材再算。' };
  } catch (e) { if (aim.value?.key === key && aim.value.busy) aim.value = e instanceof Cancelled ? null : { key, busy: false, error: (e as Error).message }; }
}
effect(() => { const a = aim.peek(); if (a?.busy && a.key !== aimKey.value) { stopNeeds(); aim.value = null; } });

/** 几条属性线：现成的在前，自己加的在后 */
const cards = computed<{ name: string; note: string; line?: Stat }[]>(() => {
  const own = lines.value.map(l => ({ name: l.name || '没起名', note: `自己加的，要 ${text(l)}`, line: l as Stat }));
  if (!single.value) return batch.value ? [...batch.value.tiers.map(t => ({ name: t.name, note: t.note, line: t as Stat })), ...own] : [];
  const a = aim.value?.key === aimKey.value ? aim.value : null;
  return [{ name: '能开工', note: least.value.craftsmanship > 1 ? '达到开工门槛就行' : '这个配方没有开工门槛', line: least.value }, { name: '做得满', note: a?.rate ? `手搓 ${pct(a.rate)} 能做到目标` : '手搓 95% 能做到目标', line: a?.line }, ...own];
});

/** 只记数值：反推时 aim 一直在变，线没变就不用重算 */
const wanted = computed(() => JSON.stringify(cards.value.map(c => c.line ? { craftsmanship: c.line.craftsmanship, control: c.line.control, cp: c.line.cp } : null)));

let turn = 0, asked = false;
/** 打开配装页才读攻略、才配 */
effect(() => {
  if (S.mode.value !== 'gear' || asked) return;
  asked = true;
  fetch(new URL('./data/guide.json', document.baseURI)).then(r => { if (!r.ok) throw 0; return r.json(); }).then(g => { guide.value = g; }).catch(() => { asked = false; error.value = '配装攻略没读到，刷新页面再试。'; });
});
effect(() => {
  const job = S.job.value;
  if (S.mode.value !== 'gear' || loading.value !== 1 || wears.value.job === job) return;
  wear(job).then(list => { if (S.job.value === job) wears.value = { job, list }; }, e => { error.value = e.message; });
});
effect(() => {
  const want: (Stat | null)[] = JSON.parse(wanted.value), on = S.mode.value === 'gear' && !S.configuring.value && loading.value === 1 && wears.value.job === S.job.value, job = S.job.value, no = banned.value, put = puts.value, level = wearing.value;
  if (!want.length || !on) return;
  const me = ++turn;
  busy.value = true; error.value = '';
  melds(job, level, want.filter(w => !!w), no.map(m => m.item), put).then(r => { if (me === turn) { let k = 0; sets.value = want.map(w => w ? r[k++] : undefined); busy.value = false; } },
    e => { if (me === turn) { busy.value = false; if (!(e instanceof Cancelled)) error.value = e.message; } });
});

/** 每种魔晶石一共要多少颗，碎掉的也算 */
function stones(s: MeldSet) {
  const sum = new Map<number, { m: Meld; count: number }>();
  for (const p of s.pieces) for (const m of p.melds) { const x = sum.get(m.item) ?? { m, count: 0 }; x.count += 1 / m.chance; sum.set(m.item, x); }
  const order = ['craft', 'control', 'cp'];
  return [...sum.values()].sort((a, b) => order.indexOf(a.m.stat) - order.indexOf(b.m.stat) || b.m.value - a.m.value);
}

/** 自己填一件的数值 */
function Fill({ k, v, set }: { k: number; v: Put; set: (p: Put) => void }) {
  const row = (label: string, of: 'stats' | 'cap') => <div class="row3">{parts.map(([x, , n]) => <Num key={x} id={`made-${k}-${of}-${x}`} label={n + label} value={v[of]![x]} max={9999} onChange={y => set({ ...v, [of]: { ...v[of]!, [x]: y } })} />)}</div>;
  return <div class="fill">{row('', 'stats')}{row('上限', 'cap')}
    <div class="row2"><Num id={`made-${k}-level`} label="品级" value={v.itemLevel ?? 0} max={9999} onChange={itemLevel => set({ ...v, itemLevel })} />
      <Num id={`made-${k}-sockets`} label="保底孔" value={v.sockets ?? 0} max={5} onChange={sockets => set({ ...v, sockets })} /></div>
    <label class="field" for={`made-${k}-over`}><span>禁断</span><select id={`made-${k}-over`} value={!v.overmeld ? '' : v.nq ? 'nq' : 'hq'} onChange={e => { const x = e.currentTarget.value; set({ ...v, overmeld: x !== '', nq: x === 'nq' }); }}><option value="hq">能，按 HQ 的成功率</option><option value="nq">能，按 NQ 的成功率</option><option value="">不能</option></select></label>
    <p class="note">填没镶的数值；品级决定镶得上几级的魔晶石。已经镶好、不打算再动的，填镶完的数值，保底孔填 0，禁断选不能。</p></div>;
}

/** 一格装备：上面选哪件，下面是镶法和镶完的数值 */
function Cell({ k, p }: { k: number; p?: MeldPiece }) {
  const [name, slot] = places[k], id = worn.value[k], key = spot(k, S.job.value), top = wearing.value;
  // 只列差不多等级的，不然太长；已经选中的那件总要列出来
  const list = wears.value.list.filter(w => w.slot === slot && (w.item === id || w.level <= top && w.level > top - 10));
  const pick = (v: number) => {
    // 第一次自己填，从现在这件的数值改起
    if (v < 0 && !made.value[key]) {
      const w = wears.value.list.find(x => x.item === (id || p?.item)) ?? list[0], none = { craftsmanship: 0, control: 0, cp: 0 };
      made.value = { ...made.value, [key]: { item: -1, stats: w?.stats ?? none, cap: w?.cap ?? none, itemLevel: w?.itemLevel ?? 0, sockets: w?.sockets ?? 0, overmeld: w?.overmeld ?? false, nq: w?.nq ?? false } };
    }
    const { [key]: _, ...rest } = chosen.value; chosen.value = v ? { ...rest, [key]: v } : rest;
  };
  const group = (label: string, of: (w: Wear) => boolean) => { const l = list.filter(of); return l.length > 0 && <optgroup label={label}>{l.map(w => <option key={w.item} value={w.item}>{w.name} {w.itemLevel}{w.nq ? ' NQ' : ''}{w.level < top ? `，${w.level} 级` : ''}</option>)}</optgroup>; };
  return <li class={cx('cell', id !== 0 && 'own')}><label for={`gear-${k}`}>{name}</label>
    <select id={`gear-${k}`} value={id} onChange={e => pick(+e.currentTarget.value)}><option value={0}>{!id && p ? `自动：${p.name} ${p.level}` : '自动选'}</option><option value={-1}>自己填数值</option>
      {group('HQ，能禁断', w => w.overmeld && !w.nq)}{group('不能禁断', w => !w.overmeld && !w.nq)}{group('NQ', w => w.nq)}</select>
    {id < 0 && <Fill k={k} v={made.value[key]} set={v => { made.value = { ...made.value, [key]: v }; }} />}
    {p && <><ol class="melds">{p.melds.map((m, i) => <li key={i} class={cx(`m-${m.stat}`, m.chance < 1 && 'over')} title={`${m.name}，成功率 ${pct(m.chance)}`}><span>{short(m)}</span>{m.chance < 1 && <em>{pct(m.chance)}</em>}</li>)}{!p.melds.length && <li class="none">不用镶</li>}</ol>
      <p class="has">{parts.filter(([x]) => p.cap[x] > 0).map(([x, , n]) => <span key={x}>{n} <b>{p.stats[x]}</b>/{p.cap[x]}</span>)}</p></>}</li>;
}

const meal = (g: Guide, n: number) => ['不用食药', `${g.food} NQ`, `${g.food} HQ`, `${g.food} HQ + ${g.potion} HQ`][n];
const pad = (u: GuideUse) => u.pads.map(p => `${p.slots}：${p.items.map(([l, n]) => `${l} 品级 ${n} 个`).join('，')}`);
const tip: Record<string, string> = { quick: '只求做完，当素材用', cheap: '素材全用 HQ', collect: '素材全用 HQ，撞上黑球也够最高档' };
const options = S.saved('macroOptions', macroDefaults);

function How({ g, u, worn }: { g: Guide; u: GuideUse; worn: Stat }) {
  const texts = toMacros(u.actions, options.value), level = recipes.value.get(u.recipe)?.name ?? u.example, off = worn.craftsmanship > u.most;
  return <details class="how"><summary><b>{u.title}</b><span>{meal(g, u.meal)}</span>{u.start > 0 && u.kind === 'gear' && <span>初期品质 {u.start}</span>}<em>{u.actions.length} 步，{secondsOf(u.actions, options.value.extra)} 秒</em>
    {u.kind === 'gear' ? <small>{pad(u).join('；')}</small> : tip[u.kind] && <small>{tip[u.kind]}</small>}</summary>
    <p class="note">比如{level}，规格一样的有 {u.count} 个，都能用这条宏。{u.live && ` 跟着实时求解手搓，初期品质 ${u.live.start} 就有 ${pct(u.live.rate)} 能做满${u.live.saves ? `，每件能少垫 ${u.live.saves} 个左右` : ''}。`}</p>
    {off && <p class="note warn">作业精度超过 {u.most}，这条宏会提前搓完。去“算宏”按你的属性重算一条。</p>}
    <div class="segments">{texts.map((t, i) => <div key={i}><button class="btn" onClick={async () => S.say(await copy(t.replace(/\n/g, '\r\n')) ? (texts.length > 1 ? `第 ${i + 1} 段复制好了` : '宏复制好了') : '浏览器不让复制，请手动选中')}>{texts.length > 1 ? `复制第 ${i + 1} 段` : '复制宏'}</button><pre>{t}</pre></div>)}</div>
  </details>;
}

export function GearPage() {
  const g = guide.value, b = batch.value, all = cards.value, ready = all.length - lines.value.length, i = Math.max(0, Math.min(at.value, all.length - 1)), own = i >= ready, set = sets.value[i], tiers = b?.tiers ?? [];
  // 自己定的，用够得着的最高那档的打法
  const tier: GuideTier | undefined = own ? [...tiers].reverse().find(t => set?.pieces.length && reaches(set.stats, t)) : tiers[i];
  const use = () => {
    S.setPanel({ ...plus(set!.stats, S.panel.value.specialist ? S.specialistBonus : { craftsmanship: 0, control: 0, cp: 0 }), level: Math.max(S.panel.value.level, recipes.value.get(tier?.uses[0]?.recipe ?? 0)?.level ?? 0) });
    S.say('已经填进属性里');
  };
  // 新线从正选着的那条改起
  const add = () => {
    const { craftsmanship, control, cp } = all[i]?.line ?? set?.stats ?? least.value;
    let n = 1; while (lines.value.some(l => l.name === `我的线 ${n}`)) n++;
    lines.value = [...lines.value, { name: `我的线 ${n}`, craftsmanship, control, cp }]; at.value = all.length;
  };
  const mine = lines.value[i - ready], edit = (v: Partial<Line>) => { lines.value = lines.value.map((l, k) => k === i - ready ? { ...l, ...v } : l); };
  const no = banned.value, need = all[i]?.line, fixed = worn.value.some(Boolean), lack = set?.most && need ? parts.filter(([x]) => set.most![x] < need[x]) : [], a = single.value && aim.value?.key === aimKey.value ? aim.value : null;
  const food = [S.food.value, S.potion.value].filter(Boolean).map(k => foods.value.get(k)?.name).join(' + ');
  return <div class="page">
    <section class="panel hero gear-top"><h1>配装</h1>
      <div class="gear-line">{g && <><span class="note">要做</span><Choice name="gear-line" label="要做什么" value={String(single.value ? -1 : b!.level)} options={[...g.batches.map(x => [String(x.level), `${x.level} 装备`] as [string, string]), ['-1', '当前配方']]} onChange={v => { line.value = +v; at.value = 1; }} /></>}
        {levels.value.length > 0 && <label class="inline" for="gear-level"><span class="note">身上穿</span><select id="gear-level" value={wearing.value} onChange={e => { gearLevel.value = +e.currentTarget.value === usual.value ? 0 : +e.currentTarget.value; }}>{levels.value.map(l => <option key={l} value={l}>{l} 级装备</option>)}</select></label>}
        {b && <span class="note">开工门槛 {b.craftsmanship} / {b.control}</span>}</div>
      {single.value && <div class="acts"><span>{S.title.value}，{S.panel.value.level} 级{jobs[S.job.value]}做，{food || '不吃食药'}{S.initialQuality.value > 0 && `，初期品质 ${S.initialQuality.value}`}</span><button class="btn" onClick={() => { S.configuring.value = true; }}>改配方和食药</button></div>}
      {b && g?.wear && g.wear < topLevel.value && <p class="note">{topLevel.value} 级的配方现在都没有开工门槛，所以这里列的还是 {g.wear} 级的。要做新配方就选上面的“当前配方”。</p>}
      {error.value && <p class="note bad" role="alert">{error.value}</p>}
      {all.length > 0 && <h2>属性线<small>选一条，下面就按它挑装备、算镶法</small></h2>}
      {all.length > 0 && <div class={cx('tiers', busy.value && 'wait')} role="radiogroup" aria-label="属性线" aria-busy={busy.value}>{all.map((c, k) => { const s = c.line && sets.value[k]; return <label key={c.name} class={cx(k === i && 'on')}>
        <input type="radio" name="gear-at" checked={k === i} onChange={() => { at.value = k; }} /><span>{c.name}</span>
        {!c.line ? <b>?</b> : !s ? <b>…</b> : s.pieces.length ? <><b>{whole(s.count)}<small> 颗</small></b><em>{text(s.stats)}</em></> : <><b>—</b><em>镶不出来</em></>}<small>{c.note}</small></label>; })}
        {lines.value.length < mostLines && <button class="btn add" onClick={add}>加一条线</button>}</div>}
      {single.value && i === 1 && (!a?.line || a.busy) && <div class="acts">{a?.busy ? <><button class="btn" onClick={() => { aim.value = a.line ? { ...a, busy: false } : null; stopNeeds(); }}>停下</button><span class="note" role="status">{a.line ? '已经有一条能用的，还在找更省的' : a.trying ? `正在试 ${text(a.trying)}` : '正在看不镶够不够'}</span></> : <><button class="btn primary" disabled={!S.ready.value} onClick={solve}>算要镶到多少</button><span class="note">{a?.error ?? '反复试做，找到 95% 能做到目标、又最省魔晶石的属性。'}</span></>}</div>}
      {mine && <div class="line-edit"><label class="field" for="line-name"><span>这条线叫</span><input id="line-name" maxLength={12} autocomplete="off" value={mine.name} onInput={e => edit({ name: e.currentTarget.value })} /></label>
        {parts.map(([x, n]) => <Num key={x} id={`line-${x}`} label={`${n}至少`} value={mine[x]} max={9999} onChange={v => edit({ [x]: v })} />)}
        <button class="btn" onClick={() => { lines.value = lines.value.filter((_, k) => k !== i - ready); at.value = Math.max(0, i - 1); }}>删掉</button></div>}
      <p class="note">依次是作业精度、加工精度、制作力，不含食药和专家。颗数是平均值，碎掉的也算。</p>
    </section>
    {all.length > 0 && <section class={cx('panel', busy.value && 'waiting')}><div class="gear-line"><h2>装备和禁断<small>{jobs[S.job.value]}，从左到右按顺序镶</small></h2>
      {fixed && <button class="btn" onClick={() => { const keep = { ...chosen.value }; places.forEach((_, k) => delete keep[spot(k, S.job.value)]); chosen.value = keep; }}>全部改回自动选</button>}</div>
      {set && need && set.pieces.length > 0 && <div class="sum">{parts.map(([x, n]) => <p key={x}><span>{n}</span><b>{set.stats[x]}</b>{need[x] > 1 && <small>要 {need[x]}</small>}</p>)}<p><span>平均用</span><b>{whole(set.count)}</b><small>颗魔晶石</small></p><button class="btn" onClick={use}>填进我的属性</button></div>}
      {set && need && !set.pieces.length && <p class="note warn" role="status">{lack.length ? `这样镶到头也不够：${lack.map(([x, n]) => `${n}最多 ${set.most![x]}，差 ${need[x] - set.most![x]}`).join('；')}。` : '三项分开都够得着，但凑不到一起。'}{fixed && '把低品级的那几件换掉，'}{no.length > 0 && '放回几种不想用的魔晶石，'}{own ? '或者把要求降低一点。' : single.value ? '或者换高一级的装备、更好的食药。' : '或者换低一档。'}</p>}
      <ul class="worn">{places.map((_, k) => <Cell key={k} k={k} p={need && set?.pieces[k]} />)}</ul>
      {set && set.pieces.length > 0 && set.count > 0 && <><h3>一共要准备<small>太贵的点“不用”，换一种镶</small></h3>
        <ul class="stones">{stones(set).map(({ m, count }) => <li key={m.item} class={`m-${m.stat}`} title={m.name}><span>{short(m)}</span><b>{whole(count)}</b><button class="btn quiet" aria-label={`不用${short(m)}`} disabled={busy.value} onClick={() => { banned.value = [...no, { item: m.item, name: short(m) }]; }}>不用</button></li>)}</ul></>}
      {no.length > 0 && <div class="acts"><span class="note">不用的</span>{no.map(x => <button key={x.item} class="btn" onClick={() => { banned.value = no.filter(v => v.item !== x.item); }}>放回{x.name}</button>)}</div>}
    </section>}
    {g && b && set && set.pieces.length > 0 && <section class="panel"><h2>这套怎么用<small>{own && tier ? `够得上${tier.name}，用它的打法` : '点开看宏'}</small></h2>
      {tier ? <div class="hows">{tier.uses.map((u, k) => <How key={`${tier.name}${k}`} g={g} u={u} worn={set.stats} />)}</div> : <p>这套够不到这批的开工门槛，或者制作力太低，没有现成的打法。先配到乞丐档的线，或者去“算宏”按你的属性算。</p>}
      <p class="note">宏按通常球色写，撞上黑球会差一点。</p></section>}
  </div>;
}
