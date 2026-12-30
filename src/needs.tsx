import { effect, signal, useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { foods, foodText } from './data';
import { Cancelled, need, stopNeeds } from './engine';
import * as S from './store';
import type { NeedNews, NeedPart, NeedReply, Setup, Stat } from './types';
import { Choice, cx, pct } from './ui';

interface Work { key: string; setup: Setup; want: number; since: number; news: Partial<Record<NeedPart, NeedNews>>; done: Partial<Record<NeedPart, NeedReply>>; spent?: number }
const work = signal<Work | null>(null), error = signal('');
/** 要的达标率，百分比 */
const want = S.saved('needWant', '95');
const keyOf = (s: Setup) => JSON.stringify([s, want.value, S.food.value, S.potion.value]);
const parts: [NeedPart, string][] = [['Food', '换食药'], ['All', '三项一起提升'], ['Craftsmanship', '只加作业精度'], ['Control', '只加加工精度'], ['CP', '只加制作力']];
const stats = (s: Stat) => `${s.craftsmanship} / ${s.control} / ${s.cp}`;
const stop = () => { stopNeeds(); work.value = null; };

// 换了配方或属性，正在算的就没用了；算完的留着，标成旧的
effect(() => { const s = S.ready.value, w = work.peek(); if (w && w.spent === undefined && (!s || keyOf(s) !== w.key)) stop(); });

async function start() {
  const setup = S.ready.value, p = S.panel.value;
  if (!setup) return;
  stopNeeds(); error.value = '';
  const key = keyOf(setup), rate = +want.value / 100, since = performance.now();
  work.value = { key, setup, want: rate, since, news: {}, done: {} };
  const mine = () => work.value?.key === key && work.value.since === since;
  const run = async (part: NeedPart) => {
    const r = await need(setup, rate, part, { craftsmanship: p.craftsmanship, control: p.control, cp: p.cp }, S.food.value, S.potion.value, n => { if (mine()) work.value = { ...work.value!, news: { ...work.value!.news, [part]: n } }; });
    if (mine()) work.value = { ...work.value!, done: { ...work.value!.done, [part]: r } };
    return r;
  };
  try {
    const now = await run('Now');
    // 现在就够了，没有可算的
    if (!now.enough) await Promise.all(parts.map(([k]) => run(k)));
    if (mine()) work.value = { ...work.value!, spent: performance.now() - since };
  } catch (e) { if (!(e instanceof Cancelled) && mine()) { work.value = null; error.value = (e as Error).message; } }
  finally { if (mine() || !work.value) stopNeeds(); }
}

function Trying({ n }: { n?: NeedNews }) {
  return n ? <span class="note">{n.sure ? '最后确认' : '正在试'} {stats(n.trying)}，{n.games} 局达标 {pct(n.reached / n.games)}</span> : <span class="note">等着算</span>;
}

function Found({ part, r }: { part: NeedPart; r: NeedReply }) {
  if (part === 'Food') {
    if (!r.foods.length) return <span class="note">没有比现在更好的食药。</span>;
    const name = (k: string) => k ? foods.value.get(k)?.name ?? k : '不用';
    return <ul class="need-foods">{r.foods.map(f => <li key={f.food + f.potion}><span><b title={[f.food, f.potion].map(k => foodText2(k)).filter(Boolean).join('\n')}>{name(f.food)} + {name(f.potion)}</b><small>{f.enough ? '' : '最好的一套，还是不够。'}吃完 {stats(f.total)}，达标 {pct(f.rate)}</small></span>
      <button class="btn small" onClick={() => { S.food.value = f.food; S.potion.value = f.potion; }}>换上</button></li>)}</ul>;
  }
  const a = r.from!, b = r.to!;
  if (!r.enough) return <span class="note">不够。加到 {part === 'All' ? stats(b) : part === 'Craftsmanship' ? b.craftsmanship : part === 'Control' ? b.control : b.cp}，达标也只有 {pct(r.rate)}</span>;
  if (part === 'All') return <span><b>{stats(b)}</b><small>每项高 {pct(b.control / a.control - 1, 1)}，达标 {pct(r.rate)}</small></span>;
  const [x, y] = part === 'Craftsmanship' ? [a.craftsmanship, b.craftsmanship] : part === 'Control' ? [a.control, b.control] : [a.cp, b.cp];
  return <span><b>{y}</b><small>还差 {y - x}，达标 {pct(r.rate)}</small></span>;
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
    {(!w || stale) && !busy && <p>属性不够时，算出加到多少才稳，换食药够不够。普通配方要一两分钟，高难会久一些。</p>}
    <div class="acts"><span>达标率要到</span><Choice name="need-want" label="要多稳" value={want.value} options={[['90', '90%'], ['95', '95%'], ['99', '99%']]} onChange={v => { want.value = v; }} />
      {busy ? <button class="btn" onClick={stop}>停</button> : <button class="btn primary" disabled={!S.ready.value} onClick={start}>{w ? '重新算' : '开始算'}</button>}
      {w && <span class="note">{busy ? `已经打了 ${all} 局，${((Math.max(tick.value, w.since) - w.since) / 1000).toFixed(0)} 秒` : `打了 ${all} 局，用了 ${(w.spent! / 1000).toFixed(0)} 秒`}</span>}</div>
    {error.value && <p class="note bad" role="alert">{error.value}</p>}
    {stale && <p class="note warn">配方或属性改过了，下面还是旧的结果。</p>}
    {w && !now && <p class="note">先看现在够不够{w.news.Now && `：${w.news.Now.games} 局达标 ${pct(w.news.Now.reached / w.news.Now.games)}`}</p>}
    {now && <p class={cx('note', now.enough ? 'good' : 'warn')} role="status">{low ? `先要能开工：${stats(now.from!)}。到了这个数，` : '现在'}{i && i.goal > 0 ? '达标' : '做成'}率 {pct(now.rate)}（{now.games} 局）{now.enough ? '，已经够了。' : `，不到 ${pct(w!.want)}。`}</p>}
    {now && !now.enough && <><dl class="need-list">{parts.map(([k, name]) => <div key={k} class={cx(w!.done[k] && (k === 'Food' ? w!.done[k]!.foods.some(f => f.enough) : w!.done[k]!.enough) && 'ok')}><dt>{name}</dt><dd>{w!.done[k] ? <Found part={k} r={w!.done[k]!} /> : <Trying n={w!.news[k]} />}</dd></div>)}</dl>
      <p class="note">依次是作业精度、加工精度、制作力，都是吃完食药之后的数。单加一项最多试到高 15%，三项一起试到高 30%。{pct(w!.want)} 上下差一两个点属于运气。</p></>}
  </section>;
}
