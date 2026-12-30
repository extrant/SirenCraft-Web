import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { recipes } from './data';
import { describe, look } from './engine';
import { dice, gradeName, Session, worthOf, type Mark, type Review } from './session';
import { cond, groups, nameOf, skills } from './skills';
import * as S from './store';
import type { Condition, Info, Setup } from './types';
import { Buffs, Choice, condName, cx, Dialog, Gauges, Icon, pct, Record, Roll, Tag, type Row } from './ui';

export const table = new Session('practice', false);
type Hint = 'off' | 'light' | 'full';
const hint = S.saved<Hint>('hint', 'light');
/** 从哪来的：自己练的可以接着打，导入的真实对局只看 */
export const imported = S.saved('practiceImported', false);

const fresh = () => 1 + Math.floor(Math.random() * 999_999);
export function begin(seed = fresh()) {
  const s = S.ready.value, i = S.info.value;
  if (!s || !i) return;
  imported.value = false; table.seed.value = seed; table.begin(s, i);
}
const again = () => { const s = table.setup.value, i = table.info.value, st = table.start.value; if (s && i && st) { imported.value = false; table.begin(s, i, st); } };
const act = (id: string) => table.play(id, { dice: dice(table.seed.value, table.length.value) });

/** 把别处做的一局拿来复盘 */
export async function review(setup: Setup, info: Info, start: NonNullable<typeof table.start.value>, marks: Mark[]) {
  imported.value = true;
  const n = await table.replay(setup, info, start, marks);
  return n;
}

export const points = (x: number) => (x * 100).toFixed(1);
export const signed = (x: number) => (x >= 0 ? '+' : '−') + points(Math.abs(x));

/** 让引擎从当前局面打到底 */
async function finish(alive: () => boolean) {
  for (let i = 0; i < 80 && alive() && !table.over.value; i++) {
    const s = table.setup.value, st = table.latest.value;
    if (!s || !st) return;
    const best = (table.current.value ?? await look(s, st)).best;
    if (!alive() || best === 'None' || !await act(best)) return;
  }
}

function Verdict({ i, r }: { i: number; r?: Review }) {
  const p = table.plies.value[i];
  if (!p) return null;
  if (!r) return <p class="verdict wait">正在看第 {i + 1} 步…</p>;
  return <div class={`verdict grade-${r.grade}`}><b>{gradeName[r.grade]}</b><p>第 {i + 1} 步 {nameOf(p.action)}{!p.success && '（失败）'}
    {r.grade === 'best' || r.grade === 'fine' ? '' : `，损失 ${points(r.loss)} 点，更好的是${nameOf(r.best)}`}。
    <span>之后出{condName(p.condition)}，运气 {signed(r.luck)}</span></p></div>;
}

/** 技能板。提示全开时每个技能都标上期望，只给方向时把够好的几个圈出来 */
export function Skills({ at, onUse, plain }: { at: number; onUse: (id: string) => void; plain?: boolean }) {
  const l = table.looks.value.get(at), h: Hint = plain ? 'off' : hint.value, s = table.setup.value;
  const best = l ? worthOf(l) : 0;
  // 没有算出来之前也能先点，规则由引擎把关
  return <div class="board">{groups.map(g => { const list = skills.filter(k => k.group === g && (k.kind !== 'specialist' || s?.specialist) && (k.kind !== 'mission' || !l || !l.skills.find(x => x.action === k.id)?.error)); return list.length > 0 && <div key={g} class="board-group"><h3>{g}</h3><div>{list.map(k => {
    const x = l?.skills.find(y => y.action === k.id), e = l?.evals.find(y => y.action === k.id), near = !!e && (k.id === l?.best || best - e.worth < 0.02);
    return <button key={k.id} class={cx('skill', h !== 'off' && near && 'near', h !== 'off' && k.id === l?.best && 'best')} aria-disabled={!!x?.error} disabled={table.busy.value && !plain} title={x?.error ? `${k.name}：${x.error}` : `${k.name}${x && x.cp ? `，制作力 ${x.cp}` : ''}${x && x.durability ? `，耐久 ${x.durability}` : ''}${x && x.success < 1 ? `，成功率 ${pct(x.success)}` : ''}`} onClick={() => { if (x?.error) S.say(`${k.name}：${x.error}`); else onUse(k.id); }}>
      <Icon id={k.id} size={34} /><span>{k.name}{x && x.success < 1 && !x.error && <small>成功率 {pct(x.success)}</small>}</span>{h === 'full' && e && <b>{(e.worth * 100).toFixed(0)}</b>}</button>;
  })}</div></div>; })}</div>;
}

interface RawStep { action: string; success: boolean; next: Condition }
interface RawRecord { time: string; recipe: number; level: number; craftsmanship: number; control: number; cp: number; specialist: boolean; fromStart: boolean; quality: number; maxQuality: number; unexplained: number; steps: RawStep[]; enhancedGood?: boolean; manipulation?: boolean }

export function Import({ onClose }: { onClose: () => void }) {
  const list = useSignal<RawRecord[]>([]), error = useSignal(''), only = useSignal('expert');
  const file = async (f?: File) => {
    if (!f) return;
    const out: RawRecord[] = [];
    for (const line of (await f.text()).split('\n')) try { const x = JSON.parse(line); if (x?.fromStart && Array.isArray(x.steps) && x.steps.length && recipes.value.has(x.recipe)) out.push(x); } catch { /* 坏行跳过 */ }
    list.value = out.reverse(); error.value = out.length ? '' : '这个文件里没有完整的制作记录。';
  };
  const open = async (x: RawRecord) => {
    const setup: Setup = { recipe: x.recipe, craftsmanship: x.craftsmanship, control: x.control, cp: x.cp, level: x.level, specialist: x.specialist, manipulation: x.manipulation ?? true, enhancedGood: x.enhancedGood ?? false, banned: [], target: 0, topOnly: false, initialQuality: 0, goodChance: 0 };
    try {
      const info = await describe(setup), steps = x.steps.filter(s => s.action !== 'None');
      const n = await review(setup, info, info.start, steps.map(s => [s.action, s.success ? 1 : 0, s.next] as Mark));
      S.mode.value = 'review'; onClose(); if (n < steps.length) S.say(`只还原了前 ${n} 步，后面对不上（可能用了 HQ 素材）`);
    } catch (e) { error.value = (e as Error).message; }
  };
  const shown = list.value.filter(x => only.value === 'all' || recipes.value.get(x.recipe)?.expert);
  return <Dialog title="复盘真实的对局" onClose={onClose}><p>选制作记录里的 .jsonl 文件，只在这台电脑上读，不上传。</p><p>插件记在 <code>%APPDATA%\XIVLauncherCN\pluginConfigs\SirenCraft\records</code>，单机版记在 <code>%LOCALAPPDATA%\SirenCraft\records</code>。</p>
    <label class="file" for="records"><input id="records" type="file" accept=".jsonl,.json,.txt" onChange={e => file(e.currentTarget.files?.[0])} /></label>
    {error.value && <p class="note bad" role="alert">{error.value}</p>}
    {list.value.length > 0 && <><Choice name="only" label="显示哪些" value={only.value} options={[['expert', '只看高难'], ['all', '全部']]} onChange={v => { only.value = v; }} />
      <ul class="records">{shown.slice(0, 200).map((x, k) => <li key={k}><button onClick={() => open(x)}><b>{recipes.value.get(x.recipe)?.name}</b><span>{new Date(x.time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}　{x.steps.length} 步　品质 {x.quality} / {x.maxQuality}</span></button></li>)}{!shown.length && <li class="empty">没有高难对局，选“全部”看看。</li>}</ul></>}
  </Dialog>;
}

/** 操练台和复盘共用的制作记录 */
export function useRows(tell: boolean): Row[] {
  const rs = table.review.value;
  return table.plies.value.map((p, k) => ({ action: p.action, condition: table.stateAt(k)!.condition, failed: !p.success, value: tell ? rs[k]?.chosen : undefined, bad: tell && !!rs[k] && !['best', 'fine'].includes(rs[k]!.grade) }));
}
export const outcomeText = () => { const o = table.outcome.value, good = table.latest.value!.quality >= table.info.value!.goal; return o === 'Completed' ? good ? '制作成功，达到目标' : '制作成功，没到目标' : o === 'Broken' ? '耐久用完，制作失败' : o === 'InProgress' ? '这一局还没做完' : '品质没达到要求'; };

export function PracticePage() {
  const opening = useSignal(false), auto = useSignal(false), live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  // 在复盘里看过的那一步不带过来；导入的真实对局只在复盘里看
  useEffect(() => { table.cursor.value = null; }, []);
  const st = table.latest.value, info = table.info.value, i = S.info.value, n = table.length.value, over = table.over.value, l = table.current.value, h = hint.value;
  const rows = useRows(h === 'full' || over), rs = table.review.value, idle = !table.setup.value || !st || !info || imported.value;
  const stale = !idle && S.ready.value && JSON.stringify(table.setup.value) !== JSON.stringify(S.ready.value);
  const run = async () => { auto.value = true; const s = table.start.value; await finish(() => live.current && auto.value && table.start.value === s); auto.value = false; };
  return <div class="page">
    {idle ? <section class="panel hero"><h1>自己做一遍，做完再对答案</h1><p>球色和成败按真实概率抽。提示可以关掉，也可以每个技能都标上期望。做完会告诉你哪几步选亏了，哪些只是运气不好。</p>
      <div class="acts"><button class="btn primary" disabled={!i} onClick={() => begin()}>开始</button><button class="btn" disabled={!i} onClick={() => { opening.value = true; }}>导入真实对局</button></div></section>
      : <>
        {stale && <p class="note warn bar">配方或属性改过了，这一局还按开始时的算。<button class="btn small" onClick={() => begin()}>按新的开始</button></p>}
        <div class="desk two"><div class="stack">
          {over ? <section class="panel ending"><h1>{outcomeText()}</h1><p class="headline"><strong><Roll v={st.quality} from={0} ms={600} /></strong><span>/ {info.maxQuality} 品质，共 {n} 步</span></p><Gauges st={st} info={info} />
            <div class="acts"><button class="btn primary" onClick={() => { S.mode.value = 'review'; }}>去复盘</button><button class="btn" onClick={() => begin()}>换一局</button><button class="btn" onClick={again}>同一局重来</button><button class="btn" onClick={() => table.back()}>撤销最后一步</button></div></section>
            : <><section class="panel"><h1 class="now">第 {st.step} 步<Tag c={st.condition} big k={n} /><small>{cond.get(st.condition)?.effect}{h === 'full' && l ? `。期望 ${points(worthOf(l))}` : ''}</small></h1><Gauges st={st} info={info} /><Buffs st={st} />{h !== 'off' && n > 0 && <Verdict i={n - 1} r={rs[n - 1]} />}</section>
              <section class="panel grow"><h2>选一个技能{h !== 'off' && !l && <small>正在算提示…</small>}</h2><Skills at={n} onUse={act} /></section></>}
          {table.error.value && <p class="note bad" role="alert">{table.error.value}</p>}
        </div><div class="stack aside">
          <section class="panel"><h2>提示</h2><fieldset class="radios"><legend class="sr">提示</legend>{([['off', '不看提示'], ['light', '圈出推荐的技能'], ['full', '标出每个技能的期望']] as const).map(([v, t]) => <label key={v}><input type="radio" name="hint" checked={h === v} onChange={() => { hint.value = v; }} />{t}</label>)}</fieldset>
            {table.setup.value!.banned.length > 0 && <p class="note">禁了技能，期望的数字偏高，只看先后。</p>}</section>
          <section class="panel grow"><h2>制作记录<small>第 {table.seed.value} 号局</small></h2><Record rows={rows} follow />
            {!over && <><div class="acts split"><button class="btn" disabled={!n || auto.value} onClick={() => table.back()}>撤销</button><button class="btn" disabled={!l || auto.value || table.busy.value} onClick={() => l && act(l.best)}>引擎走一步</button></div>
              <div class="acts split"><button class="btn" disabled={!n || auto.value} onClick={again}>重新开始</button>{auto.value ? <button class="btn" onClick={() => { auto.value = false; }}>停</button> : <button class="btn" onClick={run}>引擎做到底</button>}</div>
              <div class="acts split"><button class="btn" disabled={auto.value} onClick={() => begin()}>换一局</button></div></>}</section>
        </div></div>
      </>}
    {opening.value && <Import onClose={() => { opening.value = false; }} />}
  </div>;
}
