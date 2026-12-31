import { effect, signal, useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { Cancelled, Crashed, hq, macro, play, range, shorter, stopSlow, worst } from './engine';
import { hqPercent, itemNames } from './data';
import { fromText, macroDefaults, secondsOf, toMacros } from './macrotext';
import { nameOf, skill } from './skills';
import * as S from './store';
import type { HqPlan, Info, MacroNews, MacroRange, MacroReply, Setup, State } from './types';
import { buffsOf, copy, cx, Gauges, hasTiers, Icon, Roll, Switch, tierName, tierText } from './ui';

interface Result { key: string; info: Info; actions: string[]; states: State[]; worst: number; own: boolean; reached: boolean; guard: boolean; /** 按满品质算的 */ full: boolean;
  /** 缩短过：原来有几步 */ was?: number; /** 试过，没有更短的 */ tight?: boolean }
interface Round { no: number; goal: number; got?: number }
/** 正在算：全部是引擎报上来的真实情况 */
interface Search { key: string; info: Info; since: number; news?: MacroNews; best: number; rounds: Round[]; /** 在找更少的步数 */ short?: boolean }
const result = signal<Result | null>(null);
const search = signal<Search | null>(null);
const error = signal('');
/** 没找到宏，换成实时求解才有戏 */
const needLive = signal(false);
/** 没找到宏的真实原因：先看必要品质，再看步数，最后才是装备 */
function why(info: Info) {
  const short = longest.value < 60 ? `现在限了 ${longest.value} 步，放宽步数也许能行。` : '';
  if (info.minimumQuality > 0) return `这个配方品质不到 ${info.minimumQuality} 就算失败，没找到能做到的宏。宏看不到球色，只能按通常球色算。${short}`;
  return short ? `没找到做得完的宏。${short}` : '没找到做得完的宏，进展做不满。换更好的装备和食药再试。';
}
const options = S.saved('macroOptions', macroDefaults);
const longest = S.saved('macroMost', 60);
/** 防黑球：按最高品质和低品质出在最坏的位置来算 */
const guard = S.saved('macroGuard', false);
/** 冲满品质：不止够目标，品质做满才停 */
const full = S.saved('macroFull', false);
const copied = signal<Set<number>>(new Set());
/** 收藏品够了最高档离满品质还有差距时，这个开关才有意义 */
const canFull = (i: Info | null | undefined) => !!i && hasTiers(i) && i.maxQuality - i.goal >= 10;
/** 算宏时真正用的目标 */
const aim = (setup: Setup, info: Info) => full.value && canFull(info) ? { setup: { ...setup, target: info.maxQuality }, info: { ...info, goal: info.maxQuality }, full: true } : { setup, info, full: false };
const keyOf = (s: Setup) => JSON.stringify([S.info.value ? aim(s, S.info.value).setup : s, guard.value]);

// 换了配方、属性或步数上限，上次的提示就不作数了
effect(() => { void (S.ready.value && keyOf(S.ready.value)); void longest.value; void guard.value; void full.value; error.value = ''; needLive.value = false; });

async function solve() {
  if (!S.ready.value || !S.info.value) return;
  const { setup, info, full: whole } = aim(S.ready.value, S.info.value), key = keyOf(S.ready.value), careful = guard.value && !info.expert;
  stopSlow(); error.value = ''; needLive.value = false; result.value = null; copied.value = new Set();
  search.value = { key, info, since: performance.now(), best: -1, rounds: [] };
  const take = (m: MacroReply) => {
    if (result.value && m.actions.join() === result.value.actions.join()) return;
    result.value = { key, info, actions: m.actions, states: m.states, worst: m.worst, own: true, reached: m.reached, guard: careful, full: whole }; copied.value = new Set();
  };
  try {
    const m = await macro(setup, 400, longest.value, careful, n => {
      const s = search.value;
      if (s?.key !== key) return;
      const rounds = [...s.rounds];
      if (rounds.at(-1)?.no !== n.round) rounds.push({ no: n.round, goal: n.goal });
      let best = s.best;
      if (n.best) { take(n.best); best = careful ? n.best.worst : n.best.quality; rounds[rounds.length - 1] = { ...rounds.at(-1)!, got: best }; }
      // 换了更好的那一下只报结果，不算搜索的一步
      search.value = { ...s, best, rounds, news: n.width ? n : { ...n, goal: s.news?.goal ?? n.goal, step: s.news?.step ?? 0, width: s.news?.width ?? 0, exact: s.news?.exact } };
    });
    if (m.actions.length) take(m); else { error.value = why(info); needLive.value = info.minimumQuality > 0 || info.expert; }
    search.value = null;
  } catch (e) { if (!(e instanceof Cancelled)) { search.value = null; error.value = e instanceof Crashed && result.peek()?.key === key ? '设备内存不够，没法接着找更好的。下面这条可以用。' : (e as Error).message; } }
}
/** 品质不降，接着找步数更少的。找到一条就换上，再从它往下找 */
async function shorten() {
  const from = result.value;
  if (!S.ready.value || !S.info.value || !from || from.key !== keyOf(S.ready.value)) return;
  const { setup } = aim(S.ready.value, S.info.value);
  const key = from.key, info = from.info, was = from.was ?? from.actions.length;
  stopSlow(); error.value = ''; needLive.value = false;
  search.value = { key, info, since: performance.now(), best: from.guard ? from.worst : from.states.at(-1)!.quality, rounds: [], short: true };
  const take = (m: MacroReply) => {
    if (m.actions.length >= result.value!.actions.length) return;
    result.value = { ...from, actions: m.actions, states: m.states, worst: m.worst, reached: m.reached, was, tight: false }; copied.value = new Set();
  };
  try {
    const m = await shorter(setup, from.actions, 400, from.guard, n => {
      const s = search.value;
      if (s?.key !== key) return;
      const rounds = [...s.rounds];
      if (rounds.at(-1)?.no !== n.round) rounds.push({ no: n.round, goal: n.most });
      if (n.best && n.best.actions.length < result.value!.actions.length) { take(n.best); rounds[rounds.length - 1] = { ...rounds.at(-1)!, got: n.best.actions.length }; }
      search.value = { ...s, rounds, news: n };
    });
    if (m.actions.length) take(m);
    search.value = null; result.value = { ...result.value!, tight: true };
  } catch (e) { if (!(e instanceof Cancelled)) { search.value = null; error.value = e instanceof Crashed && result.peek()?.key === key ? '设备内存不够，没法接着找更好的。下面这条可以用。' : (e as Error).message; } }
}
const stop = () => { stopSlow(); search.value = null; };

/** 宏做得完但够不到目标时，最少放几个 HQ 素材能补上。宏不变，初期品质多多少，最后的品质就多多少 */
const short = signal<{ of: Result; need: number; plan: HqPlan } | null>(null);
effect(() => {
  const r = result.value, busy = search.value;
  if (short.peek()?.of === r) return;
  short.value = null;
  if (!r || busy || r.reached || (r.guard && r.worst < 0)) return;
  const setup: Setup = JSON.parse(r.key)[0], end = r.states.at(-1)!;
  if (setup.custom || end.progress < r.info.maxProgress || r.info.fullHq <= setup.initialQuality) return;
  const need = setup.initialQuality + r.info.goal - (r.guard ? r.worst : end.quality);
  hq(setup, need).then(plan => { if (result.peek() === r) short.value = { of: r, need, plan }; }, () => { /* 提示而已，算不出就不显示 */ });
});
/** 换一身差不多的装备，这条宏还能不能用 */
const reach = signal<{ of: Result; range: MacroRange } | null>(null);
effect(() => {
  const r = result.value, busy = search.value;
  if (reach.peek()?.of === r) return;
  reach.value = null;
  if (!r || busy || r.key !== (S.ready.peek() && keyOf(S.ready.peek()!)) || r.states.at(-1)!.progress < r.info.maxProgress) return;
  range({ ...JSON.parse(r.key)[0] }, r.actions, r.guard, S.food.peek(), S.potion.peek()).then(x => { if (x && result.peek() === r) reach.value = { of: r, range: x }; }, () => { /* 提示而已，算不出就不显示 */ });
});
function Reach({ r }: { r: Result }) {
  const x = reach.value;
  if (x?.of !== r) return null;
  const a = x.range, line = (k: string, v: string) => <div><dt>{k}</dt><dd>{v}</dd></div>;
  return <section class="panel"><h2>什么属性都能用这条宏<small>不吃食药的面板，食药和初期品质要一样</small></h2>
    <dl class="reach">{line('作业精度', a.most ? `${a.craftsmanship} 到 ${a.most}` : `${a.craftsmanship} 以上`)}{line('加工精度', `${a.control} 以上`)}{line('制作力', `${a.cp} 以上`)}</dl>
    <p class="note">{a.most ? '作业精度再高，会在加完品质之前就搓完。' : ''}在这个范围里都做得完，品质{r.reached ? '也达标' : '不会更低'}。{a.same > 1 && `难度、品质、耐久都一样的配方有 ${a.same} 个，可以共用。`}想让低一点的属性也能用，就填低的那套再算。</p></section>;
}
/** 填好初期品质，等配方数值跟着更新了再重新算 */
let refill = 0;
effect(() => { const s = S.ready.value; if (refill && s?.initialQuality === refill) { refill = 0; queueMicrotask(solve); } });
function Hq({ r }: { r: Result }) {
  const h = short.value;
  if (!h || h.of !== r || !h.plan.full) return null;
  const p = h.plan, use = p.items.filter(x => x.hq > 0);
  if (!p.quality) return <p class="note">素材全用 HQ（初期品质 {p.full}）也还差 {h.need - p.full}。</p>;
  return <p class="note good bar"><span>放 HQ 素材就够了：<b>{use.map(x => `${itemNames.value.get(x.item) ?? `物品 ${x.item}`} ${x.hq} 个`).join('、')}</b>，初期品质 {p.quality}。这是最少的放法。</span>
    <button class="btn small" onClick={() => { refill = p.quality; S.initialQuality.value = p.quality; }}>填进初期品质，重新算</button></p>;
}

/** 照着别人的宏走一遍，全程通常球色 */
async function follow(text: string) {
  if (!S.ready.value || !S.info.value) return;
  const { setup, info, full: whole } = aim(S.ready.value, S.info.value), key = keyOf(S.ready.value);
  const { actions, unknown } = fromText(text);
  error.value = ''; needLive.value = false; stop();
  if (!actions.length) { error.value = '没有认出技能。贴游戏里的宏，或者用逗号隔开的技能名都行。'; return; }
  const states: State[] = [], done: string[] = [];
  let st = info.start, why = '';
  for (const a of actions) {
    try { const m = await play(setup, st, a, true, 'Normal'); st = m.state; states.push(st); done.push(a); if (m.outcome !== 'InProgress') break; }
    catch (e) { why = `第 ${done.length + 1} 步用不出来（${(e as Error).message}）。`; break; }
  }
  if (unknown.length) why += `不认识：${unknown.slice(0, 4).join('、')}。`;
  error.value = why;
  if (!done.length) return;
  const least = await worst(setup, done).catch(() => -1);
  result.value = { key, info, actions: done, states, worst: least, own: false, reached: (guard.value && !info.expert ? least : st.quality) >= info.goal && st.progress >= info.maxProgress, guard: guard.value && !info.expert, full: whole };
  copied.value = new Set();
}

const count = (n: number) => n >= 10000 ? `${(n / 10000).toFixed(n < 1e6 ? 1 : 0)} 万` : String(n);

/** 刻度尺：实心是撞上黑球也保得住的，斜纹是不撞黑球才有的 */
function Ruler({ q, low, max, goal, trying, busy, info, guard }: { guard?: boolean; q: number; low: number; max: number; goal: number; trying?: number; busy?: boolean; info: Info }) {
  const tiers = info.tiers.map((t, k) => ({ t, k })).filter(x => x.t > 0);
  const w = (v: number) => Math.min(100, Math.max(0, v / max * 100)), small = [50, 100, 200, 500, 1000, 2000, 5000].find(x => max / x <= 25) ?? 10000, big = small * 5;
  const black = low >= 0 && low < q, shown = black || !!guard && low >= 0, safe = black ? low : q, flip = w(low) < 30, left = goal - q;
  const kept = info.tiers.filter(t => t > 0 && low >= t).length;
  const nums: number[] = []; for (let v = 0; v < max * 0.94; v += big) nums.push(v);
  return <div class={cx('ruler', busy && 'busy')}>
    <div class="ruler-top">{shown && <span class={flip ? undefined : 'left'} style={flip ? { left: w(low) + '%' } : { right: 100 - w(low) + '%' }}>{guard ? '保底' : '撞上黑球最低'} <b><Roll v={low} /></b>{guard && kept > 0 && `，够${tierName[kept - 1]}`}</span>}
      {trying !== undefined ? w(trying) < 78 ? <span class="hot" style={{ left: w(trying) + '%' }}>正在试 <b>{trying}</b></span> : <span class="hot left" style={{ right: 100 - w(trying) + '%', visibility: shown && w(trying) - w(low) < 18 ? 'hidden' : undefined }}>正在试 <b>{trying}</b></span>
        : left > 0 && q >= 0 && (w(q) < 74 ? !(shown && flip && w(q) - w(low) < 30) : !shown || w(q) - w(low) > 32) && <span class={w(q) < 74 ? undefined : 'left'} style={w(q) < 74 ? { left: w(q) + '%' } : { right: 100 - w(q) + '%' }}>还差 <b>{left}</b></span>}</div>
    <div class="ruler-bar" role="img" aria-label={`品质 ${Math.max(0, q)}，满分 ${max}${black ? `，${guard ? '撞上黑球也有' : '撞上黑球最低'} ${low}` : ''}`}>
      <i class="soft" style={{ width: w(q) + '%' }} /><i style={{ width: w(safe) + '%' }} />{tiers.map(({ t, k }) => <u key={k} class="tier" style={{ left: w(t) + '%' }} />)}{goal < max && !tiers.some(x => x.t === goal) && <u class="goal" style={{ left: w(goal) + '%' }} />}{trying !== undefined && <u style={{ left: w(trying) + '%' }} />}
      <s style={{ '--s': small / max * 100 + '%', '--b': big / max * 100 + '%' }} /></div>
    {tiers.length > 0 && <div class="ruler-tiers">{tiers.map(({ t, k }) => <span key={k} class={cx(q >= t && 'got', w(t) > 97 && 'end')} style={w(t) > 97 ? undefined : { left: w(t) + '%' }}><b>{q >= t && '✓ '}{tierName[k]}</b> <em>{Math.round(t / 10)}</em></span>)}</div>}
    <div class="ruler-nums" aria-hidden="true">{nums.map(v => <span key={v} class={w(v) > 88 ? 'close' : w(v) > 76 ? 'near' : undefined} style={{ left: w(v) + '%' }}>{v}</span>)}<span>{max}</span></div>
  </div>;
}

/** 算到哪了：已经做到的、排除掉的、正在试的，画在同一把尺子上 */
function Progress({ s, low }: { s: Search; low: number }) {
  const now = useSignal(performance.now());
  useEffect(() => { const t = setInterval(() => { now.value = performance.now(); }, 100); return () => clearInterval(t); }, []);
  const n = s.news, steps = result.value?.actions.length ?? 0, has = s.best >= 0, end = result.value?.states.at(-1), q = has ? end?.quality ?? s.best : 0;
  const line = (k: string, v: string | number) => <div><dt>{k}</dt><dd>{v}</dd></div>;
  return <section class="search" aria-label="计算过程">
    <header><h1>{s.short ? `品质不降，在找比 ${steps} 步更少的` : has ? '还在找更好的，下面这条可以先用' : `正在算 ${S.title.value}`}</h1><span class="time">{Math.max(0, (now.value - s.since) / 1000).toFixed(1)} 秒</span><button class={cx('btn', has && 'primary')} onClick={stop}>{has ? '够了，就用这条' : '取消'}</button></header>
    {s.info.maxQuality > 0 && <Ruler q={q} low={has ? low : -1} max={s.info.maxQuality} goal={s.info.goal} trying={s.short ? undefined : n?.goal} info={s.info} guard={guard.value && !s.info.expert} busy />}
    <div class="search-in"><dl class="lines">{s.short ? <>{line('现在这条', `${steps} 步`)}{line('正在试', n ? `${n.most} 步以内` : '—')}{line('品质不低于', s.best)}</> : <>{line('已经做到', has ? s.best : '还没有')}{line('正在试', n?.goal ?? '—')}{n && n.failed > Math.max(0, s.best) ? line('试过没做到', n.failed) : line('满品质', s.info.maxQuality)}</>}{n?.exact ? line('这轮算完', `${n.step}%`) : line('这轮推到', `第 ${n?.step ?? 0} 步`)}{n?.width === 0 && s.short ? line('做法', '逐步删换') : line(n?.exact ? '每层保留' : '每步保留', `${n?.width ?? 0} 个局面`)}{line('一共看过', count(n?.seen ?? 0))}</dl>
      <ol class="rounds" tabIndex={0} aria-label="每一轮的结果">{[...s.rounds].reverse().map((r, i) => <li key={r.no} class={cx(i === 0 && r.got === undefined && 'trying', r.got !== undefined && 'got')}><span>第 {r.no} 轮</span><span>试 {r.goal}{s.short && ' 步以内'}</span><b>{r.got !== undefined ? `找到 ${r.got}${s.short ? ' 步' : ''}` : i === 0 ? '进行中' : s.short ? '没找到' : '没找到更好的'}</b></li>)}</ol></div>
    <p class="sr" role="status">{s.short ? `现在 ${steps} 步` : has ? `已经做到品质 ${s.best}` : '正在计算'}</p>
  </section>;
}

function Steps({ r, at }: { r: Result; at: number | null }) {
  const cell = (k: string, v: number, b: number) => <><td>{v}</td><td class={`d-${k}`}>{v === b ? '' : (v > b ? '+' : '−') + Math.abs(v - b)}</td></>;
  return <section class="panel"><h2>每一步用完之后</h2><div class="steps" tabIndex={0} role="group" aria-label="每一步用完之后的数值"><table><thead><tr><th>步</th><th>技能</th><th>进展</th><th /><th>品质</th><th /><th>耐久</th><th /><th>制作力</th><th /><th>增益</th></tr></thead>
    <tbody>{r.actions.map((a, i) => { const s = r.states[i], b = i ? r.states[i - 1] : r.info.start; return <tr key={i} class={cx(at === i && 'on')}><td>{i + 1}</td><td><span class="step-name"><Icon id={a} size={26} />{nameOf(a)}</span></td>{cell('progress', s.progress, b.progress)}{cell('quality', s.quality, b.quality)}{cell('durability', s.durability, b.durability)}{cell('cp', s.cp, b.cp)}<td>{buffsOf(s).map(([n, v]) => <span key={n}>{n}{v && ' ' + parseInt(v)}</span>)}</td></tr>; })}</tbody></table></div></section>;
}

function Verdict({ r }: { r: Result }) {
  const end = r.states.at(-1)!, i = r.info, made = end.progress >= i.maxProgress, aimed = r.full ? '满品质' : '目标', black = !i.expert && r.worst >= 0 && r.worst < end.quality;
  const title = !made ? '这条宏做不完' : r.was && r.was > r.actions.length ? `少了 ${r.was - r.actions.length} 步，品质没有降低` : r.reached ? r.full ? r.guard ? '满品质，撞上黑球也满' : '满品质' : r.guard ? '达标，撞上黑球也够' : '达标' : r.own ? r.guard ? `够不到${aimed}，这是保底最高的一条` : `够不到${aimed}，这是找到的品质最高的一条` : `这条宏到不了${aimed}`;
  const fig = (k: string, v: string | number) => <div><dt>{k}</dt><dd>{v}</dd></div>;
  return <><div class="verdict-top"><div><h1>{title}</h1><p class="headline"><strong><Roll v={end.quality} from={0} ms={700} /></strong><span>/ {i.maxQuality} 品质</span></p></div>
    <dl class="figures">{hasTiers(i) ? fig('收藏价值', Math.floor(end.quality / 10)) : fig('HQ 率', hqPercent(end.quality, i.maxQuality) + '%')}{fig('步', r.actions.length)}{fig('秒', secondsOf(r.actions, options.value.extra))}</dl></div>
    {i.maxQuality > 0 && <Ruler q={end.quality} low={black || r.guard ? r.worst : -1} max={i.maxQuality} goal={i.goal} info={i} guard={r.guard} />}
    {hasTiers(i) && <p class="tier-text">{tierText(i, end.quality)}{black && i.tiers.some(t => t > 0 && end.quality >= t && r.worst < t) && '；撞上黑球可能掉档'}</p>}
    {r.own && r.reached && !r.guard && black && r.worst < i.goal && <p class="note warn">撞上黑球时可能{r.full ? '做不满' : '不达标'}，最坏只有 {r.worst}。想要稳，打开“防黑球”再算。</p>}<Hq r={r} /></>;
}

const tint: Record<string, string> = { 推进展: 'progress', 加品质: 'quality', 增益: 'buff', 保耐久: 'durability' };
interface Part { text: string; from: number; ids: string[]; seconds: number; lines: string[] }
/** 每一步堆高多少品质；按宏的分段排，窄屏一段一行，所以每一步都看得见 */
function Bars({ r, parts, at, pick }: { r: Result; parts: Part[]; at: number | null; pick: (i: number) => void }) {
  const byQ = r.info.maxQuality > 0, max = byQ ? r.info.maxQuality : r.info.maxProgress, val = (i: number) => { const s = i < 0 ? r.info.start : r.states[i]; return byQ ? s.quality : s.progress; };
  return <><div class="bars">{parts.map((p, k) => <section key={k} style={{ flex: `${p.ids.length} 1 ${p.ids.length * 27}px` }} aria-label={`第 ${k + 1} 段`}>
    <ol style={{ '--n': String(p.ids.length) }}>{p.ids.map((id, j) => { const i = p.from + j, b = Math.min(max, val(i - 1)), v = Math.min(max, val(i)); return <li key={j} style={{ '--i': String(i) }}><button class={cx(at === i && 'on')} aria-pressed={at === i} aria-label={`第 ${i + 1} 步 ${nameOf(id)}${v > b ? `，加 ${v - b}` : ''}`} title={nameOf(id)} onClick={() => pick(i)}>
      <span class="col"><small>{v > b && <><span>+</span>{v - b}</>}</small><i class="new" style={{ height: (v - b) / max * 100 + '%' }} /><i style={{ height: b / max * 100 + '%' }} /></span><u class={`t-${tint[skill.get(id)!.group] ?? 'none'}`} /><Icon id={id} size={32} /><span class="no">{i + 1}</span></button></li>; })}</ol>
    {parts.length > 1 && <p>第 {k + 1} 段</p>}</section>)}</div>
    <p class="legend">{Object.entries(tint).map(([n, t]) => <span key={t}><i class={`t-${t}`} />{n}</span>)}</p></>;
}

function Order({ p, k, all }: { p: Part; k: number; all: number }) {
  const done = copied.value.has(k); let n = 0;
  return <article class={cx('order', done && 'done')} style={{ '--i': String(k) }}><header><b class="order-no">{k + 1}</b><div><h3>{p.from + 1} 到 {p.from + p.ids.length} 步</h3><span>{p.lines.length} 行，{p.seconds} 秒</span></div>
    <button class="btn copy" aria-label={all > 1 ? `复制第 ${k + 1} 段` : '复制'} onClick={async () => { if (await copy(p.text.replace(/\n/g, '\r\n'))) { copied.value = new Set(copied.value).add(k); S.say(all > 1 ? `第 ${k + 1} 段复制好了` : '宏复制好了'); } else S.say('浏览器不让复制，请手动选中'); }}>{done ? <span key="d" class="tick">已复制</span> : '复制'}</button></header>
    <div class="order-text" tabIndex={0} role="group" aria-label={`第 ${k + 1} 段的内容`}>{p.lines.map((t, i) => <p key={i}>{t.startsWith('/ac') ? <Icon id={p.ids[n++]} size={24} /> : <span class="gap" />}{t}</p>)}</div></article>;
}

export function MacroPage() {
  const at = useSignal<number | null>(null), paste = useSignal(''), pasting = useSignal(false);
  const r = result.value, busy = search.value, stale = r && S.ready.value && r.key !== keyOf(S.ready.value), o = options.value;
  const set = (x: Partial<typeof o>) => { options.value = { ...o, ...x }; copied.value = new Set(); };
  useEffect(() => { at.value = null; }, [r]);
  const seen = r && at.value !== null && at.value < r.actions.length ? at.value : null;
  let from = 0;
  const parts: Part[] = r ? toMacros(r.actions, o).map(text => { const lines = text.split('\n'), ids = r.actions.slice(from, from + lines.filter(x => x.startsWith('/ac')).length), p = { text, from, ids, lines, seconds: secondsOf(ids, o.extra) }; from += ids.length; return p; }) : [];
  const st = r?.states[seen ?? r.states.length - 1], buffs = st ? buffsOf(st) : [];
  return <div class="page">
    <section class="panel hero">
      {busy ? <Progress s={busy} low={r?.worst ?? -1} /> : r ? <Verdict r={r} /> : <><h1>给 {S.title.value} 算一条宏</h1><p>全程按通常球色算，不指望高品质，只用必定成功的技能。够不到目标时，尽量把品质做高。</p>{S.info.value?.expert && !needLive.value && <p class="note warn bar">这是高难配方，球色会打乱固定宏，比如大进展会让它提前做完。建议边做边看球色。<button class="btn small" onClick={() => { S.mode.value = 'live'; }}>用实时求解</button></p>}</>}
      {!busy && <div class="acts bar"><button class="btn primary" disabled={!S.ready.value} onClick={solve}>{r ? '重新算' : '开始算'}</button>{r && !stale && r.states.at(-1)?.progress === r.info.maxProgress && <button class="btn" disabled={r.tight} onClick={shorten}>{r.tight ? `${r.actions.length} 步，没找到更短的` : '继续优化至更少的步数'}</button>}<button class="btn" onClick={() => { pasting.value = !pasting.value; }} aria-expanded={pasting.value}>试试我自己的宏</button>
        <label class="inline" for="most">最多 <select id="most" value={longest.value} onChange={e => { longest.value = +e.currentTarget.value; }}><option value="60">步数不限</option><option value="26">26 步（两个宏）</option><option value="13">13 步（一个宏）</option></select></label>
        {!S.info.value?.expert && <Switch id="guard" label="防黑球" note="撞上黑球也要达标，通常会多几步" on={guard.value} onChange={v => { guard.value = v; }} />}
        {canFull(S.info.value) && <Switch id="full" label="冲满品质" note={`够了最高档也不停，做到 ${S.info.value!.maxQuality} 为止`} on={full.value} onChange={v => { full.value = v; }} />}</div>}
      {pasting.value && !busy && <form class="paste" onSubmit={e => { e.preventDefault(); void follow(paste.value); pasting.value = false; }}><label for="paste">把宏贴进来，看它在这身装备上能做到多少</label><textarea id="paste" rows={6} value={paste.value} onInput={e => { paste.value = e.currentTarget.value; }} placeholder={'/ac 坚信 <wait.3>\n/ac 掌握 <wait.2>'} /><button class="btn primary">走一遍</button></form>}
      {error.value && <p class="note bad bar" role="alert">{error.value}{needLive.value && <button class="btn small" onClick={() => { S.mode.value = 'live'; }}>用实时求解</button>}</p>}
      {stale && !busy && <p class="note warn">配方或属性改过了，下面还是旧的结果。</p>}
    </section>
    {r && st && <>
      <section class="panel"><h2>{r.info.maxQuality ? '品质走势' : '进展走势'}<small>虚线是{r.info.maxQuality ? '满品质' : '进展满'}，点一步看用完之后的状态</small></h2>
        <Bars r={r} parts={parts} at={seen} pick={i => { at.value = at.value === i ? null : i; }} />
        <div class="finish"><h2>{seen === null ? '做完时' : `用完第 ${seen + 1} 步 ${nameOf(r.actions[seen])}`}<small>{buffs.length ? buffs.map(([n, v]) => v ? `${n} ${v}` : n).join('　') : '没有增益'}</small></h2><Gauges st={st} info={r.info} /></div></section>
      <Reach r={r} />
      <section class="panel macros"><div class="orders">{parts.map((p, k) => <Order key={k} p={p} k={k} all={parts.length} />)}</div>
        <section class="macro-options"><h2>宏的写法</h2>
          <Switch id="m-lock" label="开头加 /mlock" note="别的宏打断不了它" on={o.lock} onChange={lock => set({ lock })} />
          <Switch id="m-done" label="结尾出声提醒" on={o.done} onChange={done => set({ done })} />
          <Switch id="m-even" label="几段平均分" note="关掉就先塞满前面的" on={o.split === 'even'} onChange={v => set({ split: v ? 'even' : 'fill' })} />
          <Switch id="m-quote" label="技能名加引号" on={o.quote} onChange={quote => set({ quote })} />
          <label class="inline" for="m-extra">每步多等 <select id="m-extra" value={o.extra} onChange={e => set({ extra: +e.currentTarget.value })}><option value="0">0 秒</option><option value="1">1 秒</option><option value="2">2 秒</option></select></label>
          {o.done && <label class="inline" for="m-sound">提示音 <select id="m-sound" value={o.sound} onChange={e => set({ sound: +e.currentTarget.value })}>{Array.from({ length: 16 }, (_, i) => <option key={i} value={i + 1}>{i + 1} 号</option>)}</select></label>}
        </section></section>
      <Steps r={r} at={seen} />
    </>}
  </div>;
}
