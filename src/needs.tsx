import { effect, signal, useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { bonus, foods, foodText } from './data';
import { Cancelled, need, stopNeeds } from './engine';
import * as S from './store';
import type { NeedNews, NeedPart, NeedReply, Setup, Stat } from './types';
import { Choice, cx, pct } from './ui';

interface Work { key: string; setup: Setup; want: number; since: number; news: Partial<Record<NeedPart, NeedNews>>; done: Partial<Record<NeedPart, NeedReply>>; spent?: number; stopped?: boolean; panel: Stat; tried: Partial<Record<NeedPart, Record<string, NeedNews>>> }
const work = signal<Work | null>(null), error = signal('');
/** 要的达标率，百分比 */
const want = S.saved('needWant', '95');
const keyOf = (s: Setup) => JSON.stringify([s, want.value, S.food.value, S.potion.value]);
const parts: [NeedPart, string][] = [['Food', '换食药'], ['All', '三项一起提升'], ['Craftsmanship', '只加作业精度'], ['Control', '只加加工精度'], ['CP', '只加制作力']];
const stats = (s: Stat) => `${s.craftsmanship} / ${s.control} / ${s.cp}`;
const hit = (r: { rate: number; games: number }) => `达标 ${pct(r.rate)}（${r.games} 局）`;
// 停下来时，算完的留着，没算完的看试过的里哪个最好
const stop = () => { const w = work.peek(); stopNeeds(); if (w && w.spent === undefined) work.value = { ...w, spent: performance.now() - w.since, stopped: true }; };
function bestTried(w: Work, part: NeedPart) {
  const list = Object.values(w.tried[part] ?? {}).filter(n => n.games >= 50), rate = (n: NeedNews) => n.reached / n.games, sum = (n: NeedNews) => n.trying.craftsmanship + n.trying.control + n.trying.cp;
  const good = list.filter(n => rate(n) >= w.want);
  // 加属性的挑加得最少的，换食药的挑最稳的
  return good.length && part !== 'Food' ? good.reduce((a, b) => sum(b) < sum(a) ? b : a) : list.length ? list.reduce((a, b) => rate(b) > rate(a) ? b : a) : undefined;
}
/** 吃完是这个数的那套食药 */
function foodsFor(p: Stat, t: Stat) {
  const all = [...foods.value.values()], of = (potion: boolean) => [undefined, ...all.filter(f => f.potion === potion)];
  for (const f of of(false)) for (const d of of(true)) {
    const a = bonus(f, p as never), b = bonus(d, p as never);
    if ((['craftsmanship', 'control', 'cp'] as const).every(k => p[k] + a[k] + b[k] === t[k])) return [f?.key ?? '', d?.key ?? ''];
  }
}

// 换了配方或属性，正在算的就没用了；算完的留着，标成旧的
effect(() => { const s = S.ready.value, w = work.peek(); if (w && w.spent === undefined && (!s || keyOf(s) !== w.key)) stop(); });

async function start() {
  const setup = S.ready.value, p = S.panel.value;
  if (!setup) return;
  stopNeeds(); error.value = '';
  const key = keyOf(setup), rate = +want.value / 100, since = performance.now();
  const panel = { craftsmanship: p.craftsmanship, control: p.control, cp: p.cp };
  work.value = { key, setup, want: rate, since, news: {}, done: {}, panel, tried: {} };
  const mine = () => work.value?.key === key && work.value.since === since;
  const run = async (part: NeedPart) => {
    const r = await need(setup, rate, part, panel, S.food.value, S.potion.value, n => { const w = work.value; if (mine() && w) work.value = { ...w, news: { ...w.news, [part]: n }, tried: { ...w.tried, [part]: { ...w.tried[part], [stats(n.trying)]: n } } }; });
    if (mine()) work.value = { ...work.value!, done: { ...work.value!.done, [part]: r } };
    return r;
  };
  try {
    // 一起开算；现在就够的话，别的不用算了
    const now = run('Now'), rest = Promise.all(parts.map(([k]) => run(k)));
    rest.catch(() => { /* 被下面停掉的，不是出错 */ });
    if (!(await now).enough) await rest;
    if (mine()) work.value = { ...work.value!, spent: performance.now() - since };
  } catch (e) { if (!(e instanceof Cancelled) && mine()) { work.value = null; error.value = (e as Error).message; } }
  finally { if (mine() || !work.value) stopNeeds(); }
}

function Trying({ n }: { n?: NeedNews }) {
  return n ? <span class="note">{n.sure ? '最后确认' : '正在试'} {stats(n.trying)}，{n.games} 局达标 {pct(n.reached / n.games)}</span> : <span class="note">等着算</span>;
}

function Halted({ w, part }: { w: Work; part: NeedPart }) {
  const n = bestTried(w, part);
  if (!n) return <span class="note">还没算到</span>;
  const ok = n.reached / n.games >= w.want, eat = part === 'Food' ? foodsFor(w.panel, n.trying) : undefined, name = (k: string) => k ? foods.value.get(k)?.name ?? k : '不用';
  const text = `${ok ? '大概够，没确认' : '试过的里最好的，还不够'}：${eat ? `吃完 ${stats(n.trying)}，` : ''}${hit({ rate: n.reached / n.games, games: n.games })}`;
  return eat ? <ul class="need-foods"><li><span><b>{name(eat[0])} + {name(eat[1])}</b><small>{text}</small></span><button class="btn small" onClick={() => { S.food.value = eat[0]; S.potion.value = eat[1]; }}>换上</button></li></ul>
    : <span><b>{part === 'Craftsmanship' ? n.trying.craftsmanship : part === 'Control' ? n.trying.control : part === 'CP' ? n.trying.cp : stats(n.trying)}</b><small>{text}</small></span>;
}

function Found({ part, r }: { part: NeedPart; r: NeedReply }) {
  if (part === 'Food') {
    if (!r.foods.length) return <span class="note">没有比现在更好的食药。</span>;
    const name = (k: string) => k ? foods.value.get(k)?.name ?? k : '不用';
    return <ul class="need-foods">{r.foods.map(f => <li key={f.food + f.potion}><span><b title={[f.food, f.potion].map(k => foodText2(k)).filter(Boolean).join('\n')}>{name(f.food)} + {name(f.potion)}</b><small>{f.enough ? '' : '最好的一套，还是不够。'}吃完 {stats(f.total)}，{hit(f)}</small></span>
      <button class="btn small" onClick={() => { S.food.value = f.food; S.potion.value = f.potion; }}>换上</button></li>)}</ul>;
  }
  const a = r.from!, b = r.to!;
  const more = r.tool && <small>要配上{r.tool}这类工具，光靠制作装镶不到</small>;
  if (!r.enough && !r.games) return <span class="note">{r.capped ? '其他两项不降的话，这项已经镶到头了，再多镶不出来。' : '加不了。'}</span>;
  if (!r.enough) return <span class="note">不够。{r.capped ? '最多镶到' : '加到'} {part === 'All' ? stats(b) : part === 'Craftsmanship' ? b.craftsmanship : part === 'Control' ? b.control : b.cp}，达标也只有 {pct(r.rate)}{more}</span>;
  if (part === 'All') return <span><b>{stats(b)}</b><small>每项高 {pct(b.control / a.control - 1, 1)}，{hit(r)}</small>{more}</span>;
  const [x, y] = part === 'Craftsmanship' ? [a.craftsmanship, b.craftsmanship] : part === 'Control' ? [a.control, b.control] : [a.cp, b.cp];
  return <span><b>{y}</b><small>还差 {y - x}，{hit(r)}</small>{more}</span>;
}
const foodText2 = (k: string) => { const f = foods.value.get(k); return f ? `${f.name}：${foodText(f)}` : ''; };

/** 反推还差多少属性 */
export function Needs() {
  const w = work.value, busy = !!w && w.spent === undefined, now = w?.done.Now, tick = useSignal(0);
  useEffect(() => { if (!busy) return; const t = setInterval(() => { tick.value = performance.now(); }, 200); return () => clearInterval(t); }, [busy]);
  const stale = w && !busy && S.ready.value && w.key !== keyOf(S.ready.value), i = S.info.value;
  const low = now?.from && w && (now.from.craftsmanship > w.setup.craftsmanship || now.from.control > w.setup.control);
  const all = w ? Object.values(w.news).reduce((n, x) => n + x!.all, 0) : 0;
  return <section class="panel wide needs"><h2>还差多少属性<small>跟着实时求解做，按真实球色一局局打出来的</small></h2>
    {(!w || stale) && !busy && <p>属性不够时，算出加到多少才稳，换食药够不够。一般十几秒，随时可以停，停下就给出当时的结果。</p>}
    <div class="acts"><span>达标率要到</span><Choice name="need-want" label="要多稳" value={want.value} options={[['90', '90%'], ['95', '95%'], ['99', '99%']]} onChange={v => { want.value = v; }} />
      {busy ? <button class="btn" onClick={stop}>停</button> : <button class="btn primary" disabled={!S.ready.value} onClick={start}>{w ? '重新算' : '开始算'}</button>}
      {w && <span class="note">{busy ? `已经打了 ${all} 局，${((Math.max(tick.value, w.since) - w.since) / 1000).toFixed(0)} 秒` : `${w.stopped ? '停下了，' : ''}打了 ${all} 局，用了 ${(w.spent! / 1000).toFixed(0)} 秒`}</span>}</div>
    {error.value && <p class="note bad" role="alert">{error.value}</p>}
    {stale && <p class="note warn">配方或属性改过了，下面还是旧的结果。</p>}
    {w && !now && <p class="note">{w.stopped ? '现在够不够还没确认' : '先看现在够不够'}{w.news.Now && `：${w.news.Now.games} 局达标 ${pct(w.news.Now.reached / w.news.Now.games)}`}</p>}
    {now && <p class={cx('note', now.enough ? 'good' : 'warn')} role="status">{low ? `先要能开工：${stats(now.from!)}。到了这个数，` : '现在'}{i && i.goal > 0 ? '达标' : '做成'}率 {pct(now.rate)}（{now.games} 局）{now.enough ? '，已经够了。' : w!.want - now.rate <= 0.02 ? `，刚好卡在 ${pct(w!.want)} 上下。` : `，不到 ${pct(w!.want)}。`}</p>}
    {w && !now?.enough && <><dl class="need-list">{parts.map(([k, name]) => <div key={k} class={cx(w!.done[k] && (k === 'Food' ? w!.done[k]!.foods.some(f => f.enough) : w!.done[k]!.enough) && 'ok')}><dt>{name}</dt><dd>{w!.done[k] ? <Found part={k} r={w!.done[k]!} /> : w!.stopped ? <Halted w={w!} part={k} /> : <Trying n={w!.news[k]} />}</dd></div>)}</dl>
      <p class="note">依次是作业精度、加工精度、制作力，都是吃完食药之后的数。{parts.some(([k]) => w!.done[k]?.checked) ? '只试装备真能镶出来的数：满级的装备随便换、随便禁断，其他项不降。' : '单加一项最多试到高 15%，三项一起试到高 30%，没查装备镶不镶得出。'}看得出够或不够就不再多打，所以局数有多有少。数字略偏保守，差一两个点属于运气。</p></>}
  </section>;
}
