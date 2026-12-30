import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { knobs } from './engine';
import * as S from './store';
import type { Knob, Tuning } from './types';
import { Choice } from './ui';

const all = signal<Knob[]>([]);
const ids: (keyof Tuning)[] = ['pace', 'safeBelow', 'timedPace', 'depth'];
/** 链接里带来的参数：只留认得的数字，范围由引擎把关 */
export const tuned = (x: any): Tuning => Object.fromEntries(ids.filter(k => Number.isFinite(x?.[k])).map(k => [k, x[k]]));

const near = (k: Knob, a: number, b: number) => Math.abs(a - b) < k.step / 2;
const valueOf = (k: Knob) => Math.min(k.max, Math.max(k.min, S.tuning.value[k.id] ?? k.default));
const text = (k: Knob, v: number) => `${v.toFixed(k.digits)} ${k.unit}`;
/** 和默认一样就不记，以后默认值变了也跟着变 */
function set(k: Knob, v: number) {
  const { [k.id]: _, ...rest } = S.tuning.value;
  S.tuning.value = near(k, v, k.default) ? rest : { ...rest, [k.id]: +v.toFixed(k.digits) };
}

/** 直接打字填数，回车或点别处生效；超出范围收回来，认不出就放回原来的 */
function Typed({ k, v }: { k: Knob; v: number }) {
  const [at, edit] = useState<string | null>(null);
  const done = () => {
    if (at === null) return;
    const n = at.trim() === '' ? NaN : +at.replace('%', '');
    if (Number.isFinite(n)) set(k, Math.min(k.max, Math.max(k.min, n)));
    edit(null);
  };
  return <input class="num" inputMode="decimal" autocomplete="off" aria-label={`${k.name}，填 ${k.min} 到 ${k.max}`} title={`${k.min.toFixed(k.digits)}～${k.max.toFixed(k.digits)}，回车确认`} value={at ?? v.toFixed(k.digits)}
    onInput={e => edit(e.currentTarget.value)} onFocus={e => e.currentTarget.select()} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') done(); }} />;
}

function One({ k }: { k: Knob }) {
  const v = valueOf(k), at = k.presets.findIndex(p => near(k, p.value, v)), id = 'k-' + k.id;
  return <div class="knob">
    <h3>{k.name}<small>{text(k, v)}</small></h3>
    <p class="note">{k.about}</p>
    <Choice name={id} label={k.name} value={String(at)} options={k.presets.map((p, i) => [String(i), p.name])} onChange={i => set(k, k.presets[+i].value)} />
    <p>{at < 0 ? '自己填的数，没有实测数据。' : k.presets[at].note}{at >= 0 && near(k, v, k.default) && '（默认）'}</p>
    {k.presets.length > 2 && <div class="fine"><input id={id} type="range" aria-label={`${k.name}，拖动`} min={k.min} max={k.max} step={k.step} value={v} aria-valuetext={text(k, v)} onInput={e => set(k, +e.currentTarget.value)} />
      <Typed k={k} v={v} /><span>{k.unit}</span></div>}
  </div>;
}

export function Knobs() {
  useEffect(() => { if (!all.value.length) knobs().then(x => { all.value = x; }, () => { /* 引擎没起来时整页都有提示 */ }); }, []);
  const n = Object.keys(S.tuning.value).length;
  return <section class="panel wide"><h2>求解参数<small>{n ? `调过 ${n} 项` : '全部是默认值'}</small></h2>
    <p class="note">默认值适合大多数配方，不确定就不用动。百分数是评测里的实测结果，你的装备和配方会有出入。算宏不看这些参数。</p>
    <div class="knobs">{all.value.map(k => <One key={k.id} k={k} />)}</div>
    {n > 0 && <div class="acts"><button class="btn small" onClick={() => { S.tuning.value = {}; }}>全部恢复默认</button></div>}
  </section>;
}
