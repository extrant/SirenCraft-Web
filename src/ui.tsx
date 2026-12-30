import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { job } from './store';
import { cond, nameOf, skill } from './skills';
import type { Condition, Info, Look, State } from './types';

export const pct = (x: number, d = 0) => (x * 100).toFixed(d) + '%';
/** Preact 11 不会给数字样式补单位 */
const px = (n: number) => n + 'px';
export const cx = (...x: (string | false | undefined | null)[]) => x.filter(Boolean).join(' ');

export function Icon({ id, size = 40, job: j }: { id: string; size?: number; job?: number }) {
  const s = skill.get(id);
  if (!s) return <span class="icon icon-none" style={{ width: px(size), height: px(size) }} />;
  return <span class="icon" role="img" aria-label={s.name} style={{ width: px(size), height: px(size), backgroundImage: `url(${new URL(`./icons/${j ?? job.value}.webp`, document.baseURI).href})`, backgroundPosition: `${s.index % 8 / 7 * 100}% ${Math.floor(s.index / 8) / 4 * 100}%` }} />;
}

export const Orb = ({ c, size = 16 }: { c: Condition; size?: number }) => <i class={`orb orb-${c}`} style={{ width: px(size), height: px(size) }} aria-hidden="true" />;

/** 系统里关掉动画的人，数字直接到位 */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 滚动到新值的数字。页面在后台时浏览器不给动画帧，直接换 */
export function Roll({ v, from, ms = 320 }: { v: number; from?: number; ms?: number }) {
  const [n, set] = useState(from === undefined || calm() ? v : from), at = useRef(n);
  useEffect(() => {
    const a = at.current;
    if (a === v || calm() || document.hidden) { at.current = v; set(v); return; }
    let id = 0; const t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, Math.max(0, (t - t0) / ms)); at.current = Math.round(a + (v - a) * (1 - (1 - k) ** 3)); set(at.current); if (k < 1) id = requestAnimationFrame(step); };
    id = requestAnimationFrame(step); return () => cancelAnimationFrame(id);
  }, [v]);
  return <>{n}</>;
}

/** 球色牌。换球色时翻一下 */
export const Tag = ({ c, big, k }: { c: Condition; big?: boolean; k?: string | number }) => <span key={k ?? c} class={cx('ball', `c-${c}`, big && 'big')}>{condName(c)}</span>;

/** 竖着的期望条，满分 100 */
export function EvalBar({ v, off }: { v?: number; off?: boolean }) {
  const last = useRef(0); if (v !== undefined) last.current = v;
  const n = Math.round(last.current * 100);
  if (off) return <div class="evalbar" role="img" aria-label="禁用了技能，期望不准，不显示" title="禁用了技能，期望不准，不显示" />;
  return <div class="evalbar" role="img" aria-label={`期望 ${n}，满分 100`} title="期望，满分 100"><i style={{ height: Math.max(6, n) + '%' }}><Roll v={n} /></i></div>;
}

/** 引擎比较过的技能，从好到差 */
export function Options({ l, mine, most = 5, rough }: { l?: Look; mine?: string; most?: number; rough?: boolean }) {
  const best = l?.evals.find(e => e.action === l.best)?.worth ?? 0;
  const rows = l ? [...l.evals].sort((a, b) => +(b.action === l.best) - +(a.action === l.best) || b.worth - a.worth).filter((x, k) => k < most || x.action === mine) : [];
  return <section class="panel options"><h2>可选技能<small>{rough ? '禁了技能，数字偏高，只看先后' : '期望，满分 100'}</small></h2>
    <ol style={{ minHeight: px(most * 43) }}>{rows.map(e => <li key={e.action} class={cx(e.action === l!.best && 'first', e.action === mine && 'mine', best - e.worth < 0.0005 && 'same')}><Icon id={e.action} size={28} /><span>{nameOf(e.action)}</span><b>{(e.worth * 100).toFixed(1)}</b><em>{e.action === l!.best ? '最好' : best - e.worth < 0.0005 ? '相当' : '−' + ((best - e.worth) * 100).toFixed(1)}</em></li>)}</ol></section>;
}

export interface Row { action: string; condition: Condition; failed?: boolean; value?: number; bad?: boolean }
/** 制作记录：色条是用技能时的球色，右边是选这个技能时的期望 */
export function Record({ rows, current, onPick, follow, hint }: { rows: Row[]; current?: number; onPick?: (i: number) => void; follow?: boolean; hint?: string }) {
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight; }, [rows.length]);
  return <ol class={cx('record', follow && 'follow')} ref={box}>{rows.map((r, i) => <li key={i} class={cx(r.bad && 'bad', current === i && 'on')}>
    <button disabled={!onPick} onClick={() => onPick?.(i)} title={hint} aria-current={current === i ? 'step' : undefined} aria-label={`第 ${i + 1} 步 ${nameOf(r.action)}${r.failed ? '（失败）' : ''}，球色${condName(r.condition)}`}>
      <span class="no">{i + 1}</span><i class={`c-${r.condition}`} /><Icon id={r.action} size={26} /><span class="name">{nameOf(r.action)}</span>{r.failed && <em>失败</em>}<b>{r.value === undefined ? '' : (r.value * 100).toFixed(0)}</b></button></li>)}
    {!rows.length && <li class="none">还没有步骤</li>}</ol>;
}

/** 收藏品按收藏价值分档，少数只有两档 */
export const hasTiers = (i: Info) => i.tiers.some(t => t > 0);
export const tierName = ['一档', '二档', '三档'];
/** 现在在哪一档，离下一档差多少收藏价值 */
export function tierText(i: Info, quality: number) {
  if (!hasTiers(i)) return undefined;
  const list = i.tiers.filter(t => t > 0), at = list.filter(t => quality >= t).length;
  return (at ? `已到${tierName[at - 1]}` : '还没到一档') + (at < list.length ? `，离${tierName[at]}还差 ${Math.ceil((list[at] - quality) / 10)} 收藏价值` : '');
}
export function Gauge({ kind, name, value, max, gain = 0, marks = [], note }: { kind: string; name: string; value: number; max: number; gain?: number; marks?: number[]; note?: string }) {
  const w = (x: number) => max ? Math.min(100, Math.max(0, x / max * 100)) + '%' : '0%';
  return <div class={`gauge gauge-${kind}`}>
    <span class="gauge-name">{name}</span>
    <span class="gauge-bar">{gain !== 0 && <i class="ghost" style={{ width: w(Math.max(value, value + gain)) }} />}<i style={{ width: w(Math.min(value, value + gain)) }} />{marks.filter(m => m > 0 && m < max).map(m => <u key={m} class={cx(value >= m && 'got')} style={{ left: w(m) }} />)}</span>
    <span class="gauge-num"><b><Roll v={value} /></b> / {max}</span>
    {note && <span class="gauge-note">{note}</span>}
  </div>;
}

export function Gauges({ st, info, skill: k }: { st: State; info: Info; skill?: { progress: number; quality: number; durability: number; cp: number } }) {
  return <div class="gauges">
    <Gauge kind="progress" name="进展" value={st.progress} max={info.maxProgress} gain={k ? Math.min(k.progress, info.maxProgress - st.progress) : 0} />
    <Gauge kind="quality" name="品质" value={st.quality} max={info.maxQuality} gain={k ? Math.min(k.quality, info.maxQuality - st.quality) : 0} marks={hasTiers(info) ? info.tiers : [info.goal]} note={tierText(info, st.quality)} />
    <Gauge kind="durability" name="耐久" value={st.durability} max={info.maxDurability} gain={k ? -Math.min(k.durability, st.durability) : 0} />
    <Gauge kind="cp" name="制作力" value={st.cp} max={info.maxCp} gain={k ? -k.cp : 0} />
  </div>;
}

export function buffsOf(s: State): [string, string][] {
  const b: [string, string][] = [];
  const add = (n: string, v: number, unit = ' 次') => { if (v > 0) b.push([n, v + unit]); };
  add('内静', s.innerQuiet, ' 档'); add('阔步', s.greatStrides); add('改革', s.innovation); add('崇敬', s.veneration); add('坚信', s.muscleMemory); add('俭约', s.wasteNot); add('掌握', s.manipulation);
  add('最终确认', s.finalAppraisal); add('宇宙稳手', s.steadyHand);
  if (s.expedience) b.push(['良机', '']);
  if (s.trainedPerfectionActive) b.push(['绝技', '']);
  if (s.heartAndSoulActive) b.push(['专心致志', '']);
  if (s.materialMiracleMs > 0) b.push(['奇迹之材', Math.round(s.materialMiracleMs / 1000) + ' 秒']);
  return b;
}
export function Buffs({ st }: { st: State }) {
  const b = buffsOf(st);
  return <ul class="buffs" aria-label="增益">{b.length ? b.map(([n, v]) => <li key={n}>{n}{v && <b>{v}</b>}</li>) : <li class="none">没有增益</li>}</ul>;
}

/** 可以写算式的数字框：656+100 */
export function Num({ id, label, value, onChange, min = 0, max = 99999, hint, plus }: { id: string; label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; hint?: string; plus?: number }) {
  const [text, setText] = useState<string | null>(null);
  const done = () => {
    if (text === null) return;
    const parts = text.replace(/\s/g, '').match(/[+-]?\d+/g), n = parts?.join('') === text.replace(/\s/g, '') ? parts.reduce((a, b) => a + +b, 0) : NaN;
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    setText(null);
  };
  return <label class="field" for={id}><span>{label}{!!plus && <b class="plus">+{plus}</b>}</span>
    <input id={id} class="num" inputMode="numeric" autocomplete="off" value={text ?? String(value)} onInput={e => setText(e.currentTarget.value)} onFocus={e => e.currentTarget.select()} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') done(); }} />
    {hint && <small>{hint}</small>}</label>;
}

export const Switch = ({ id, label, on, onChange, note }: { id: string; label: string; on: boolean; onChange: (v: boolean) => void; note?: string }) =>
  <label class="switch" for={id}><input id={id} type="checkbox" role="switch" checked={on} onChange={e => onChange(e.currentTarget.checked)} /><i aria-hidden="true" /><span>{label}{note && <small>{note}</small>}</span></label>;

/** 单选的一排按钮，用真正的 radio，方向键自然可用 */
export function Choice<T extends string>({ name, label, value, options, onChange }: { name: string; label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <fieldset class="choice"><legend class="sr">{label}</legend>{options.map(([v, t]) =>
    <label key={v}><input type="radio" name={name} value={v} checked={v === value} onChange={() => onChange(v)} /><span>{t}</span></label>)}</fieldset>;
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} class={cx('dialog', wide && 'wide')} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === ref.current) onClose(); }}>
    <div class="dialog-in"><header><h2>{title}</h2><button class="btn quiet" onClick={onClose}>关闭</button></header>{children}</div>
  </dialog>;
}

export const condName = (c: Condition) => cond.get(c)?.name ?? '';
export async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; document.body.append(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  }
}
