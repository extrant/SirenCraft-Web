import { useSignal } from '@preact/signals';
import { recipes } from './data';
import { begin, imported, Import, outcomeText, points, signed, Skills, table, useRows } from './practice';
import { gradeName, worthOf, type Review } from './session';
import { nameOf } from './skills';
import * as S from './store';
import { condName, cx, Dialog, Gauges, Icon, Options, Record, Tag } from './ui';

/** 期望的走势。纵轴只留用得上的一段，不然一条线几乎是平的 */
function Curve({ at, bad }: { at: number; bad: number[] }) {
  const n = table.length.value, vs = Array.from({ length: n + 1 }, (_, i) => table.worthAt(i));
  const known = vs.filter((v): v is number => v !== undefined), low = Math.max(0, Math.floor((Math.min(1, ...known) - 0.05) * 10) / 10);
  const x = (i: number) => (i + 0.5) / (n + 1) * 100, y = (v: number) => (1 - (Math.min(1, v) - low) / (1 - low)) * 100;
  return <div class="curve"><div class="curve-in">
    {[1, (1 + low) / 2, low].map(v => <span key={v} class="curve-line" style={{ top: y(v) + '%' }}><b>{Math.round(v * 100)}</b></span>)}
    <i class="curve-at" style={{ left: x(at + 1) + '%' }} />
    <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={vs.map((v, i) => v === undefined ? '' : `${x(i)},${y(v)}`).filter(Boolean).join(' ')} /></svg>
    {bad.map((i, k) => { const v = vs[i + 1]; return v !== undefined && <button key={i} class={cx('curve-dot', i === at && 'on')} style={{ left: x(i + 1) + '%', top: y(v) + '%', '--i': String(k) }} aria-label={`第 ${i + 1} 步，选亏了`} onClick={() => { table.cursor.value = i; }}><span class={cx(x(i + 1) < 12 && 'right')}>{k < 4 || i === at ? `第 ${i + 1} 步` : ''}</span></button>; })}
  </div></div>;
}

/** 不看答案，自己先选一次 */
function Quiz({ i, onClose }: { i: number; onClose: () => void }) {
  const last = useSignal(''), l = table.looks.value.get(i), st = table.stateAt(i)!;
  if (!l) return null;
  const e = l.evals.find(x => x.action === last.value), best = worthOf(l), okay = last.value === l.best || !!e && best - e.worth < 0.02;
  return <Dialog title={`第 ${i + 1} 步，你会用哪个`} onClose={onClose} wide><p class="now"><Tag c={st.condition} big /></p><Gauges st={st} info={table.info.value!} />
    {last.value && <p class={cx('note', okay ? 'good' : 'warn')} role="status">{okay ? `对，${nameOf(last.value)}可以。` : `${nameOf(last.value)}${e ? `要损失 ${points(best - e.worth)} 点` : '不在引擎考虑的技能里'}，再想想。`}</p>}
    <Skills at={i} plain onUse={id => { last.value = id; }} /></Dialog>;
}

export function ReviewPage() {
  const opening = useSignal(false), quiz = useSignal(false), rows = useRows(true);
  const n = table.length.value, info = table.info.value, st = table.latest.value, setup = table.setup.value, rs = table.review.value;
  const dialog = opening.value && <Import onClose={() => { opening.value = false; }} />;
  if (!n || !info || !st || !setup) return <div class="page"><section class="panel hero"><h1>还没有可以复盘的制作</h1><p>在操练台做一局，或者导入插件记下的真实对局。</p><div class="acts"><button class="btn primary" onClick={() => { S.mode.value = 'practice'; }}>去操练台</button><button class="btn" disabled={!S.info.value} onClick={() => { opening.value = true; }}>导入真实对局</button></div></section>{dialog}</div>;
  const done = rs.filter((r): r is Review => !!r), left = n - done.length, good = done.filter(r => r.grade === 'best' || r.grade === 'fine').length;
  const lost = done.reduce((a, r) => a + r.loss, 0), luck = done.reduce((a, r) => a + r.luck, 0);
  const bad = rs.map((r, i) => [r, i] as const).filter((x): x is readonly [Review, number] => !!x[0] && !['best', 'fine'].includes(x[0].grade)), worst = [...bad].sort((a, b) => b[0].loss - a[0].loss);
  const at = Math.min(n - 1, table.cursor.value ?? worst[0]?.[1] ?? n - 1), r = rs[at], p = table.plies.value[at], l = table.looks.value.get(at), here = table.stateAt(at)!, fine = !r || r.grade === 'best' || r.grade === 'fine';
  const jump = (d: 1 | -1) => { const list = bad.map(x => x[1]), to = d > 0 ? list.find(i => i > at) : [...list].reverse().find(i => i < at); if (to !== undefined) table.cursor.value = to; };
  const line = (k: string, v: string) => <div><dt>{k}</dt><dd>{v}</dd></div>;
  return <div class="page"><div class="desk two"><div class="stack">
    <section class="panel"><h1>{outcomeText()}，品质 {st.quality}</h1>{imported.value && <p class="note">{recipes.value.get(setup.recipe)?.name}，{setup.craftsmanship} / {setup.control} / {setup.cp}</p>}<Curve key={String(table.start.value === null) + n} at={at} bad={worst.map(x => x[1])} /></section>
    <section class="panel grow"><h2>制作记录<small>色条是当时的球色，右边是选它时的期望</small></h2><div class="wide-record"><Record rows={rows} current={at} onPick={i => { table.cursor.value = i; }} /></div></section>
  </div><div class="stack aside">
    <section class="panel"><dl class="lines">{line('选对的步数', `${good} / ${done.length}`)}{line('选错损失', `${points(lost)} 点`)}{line('运气', `${signed(luck)} 点`)}{line('离目标', st.quality >= info.goal ? '已达到' : `差 ${info.goal - st.quality}`)}</dl><p class="note">{left > 0 ? `还有 ${left} 步在算。` : ''}一点就是期望的百分之一。引擎也有误差，差两点以内都算选对。</p></section>
    <section class="panel step" key={at}><h2>第 {at + 1} 步<Tag c={here.condition} /></h2>
      <p class="chose"><small>用了</small><Icon id={p.action} size={40} />{nameOf(p.action)}{!p.success && '（失败）'}<b class={cx(!fine && 'bad')}>{r ? points(r.chosen) : '…'}</b></p>
      {r && !fine && <p class="chose better"><small>更好</small><Icon id={r.best} size={40} />{nameOf(r.best)}<b>{points(r.before)}</b></p>}
      <p>{!r ? '正在算这一步…' : fine ? '这一步选得对。' : `${gradeName[r.grade]}，损失 ${points(r.loss)} 点${worst[0]?.[1] === at ? '，是这一局最大的一次' : ''}。`}{r && `之后出${condName(p.condition)}，运气 ${signed(r.luck)}。`}</p>
      {!imported.value && <button class="btn primary" onClick={() => { table.back(at); S.mode.value = 'practice'; }}>从这一步重做</button>}
      <div class="acts split"><button class="btn" disabled={!bad.some(x => x[1] < at)} onClick={() => jump(-1)}>上一处失误</button><button class="btn" disabled={!bad.some(x => x[1] > at)} onClick={() => jump(1)}>下一处失误</button></div>
      <button class="btn" disabled={!l} onClick={() => { quiz.value = true; }}>不看答案，自己选一次</button>
      <Gauges st={here} info={info} /></section>
    <Options l={l} mine={p.action} rough={setup.banned.length > 0} />
    <section class="panel"><h2>再做一次</h2><p>同一个配方，球色重新随机。</p><div class="acts split"><button class="btn" disabled={!S.ready.value} onClick={() => { begin(); S.mode.value = 'practice'; }}>开始</button><button class="btn" onClick={() => { opening.value = true; }}>导入真实对局</button></div></section>
  </div></div>{quiz.value && <Quiz i={at} onClose={() => { quiz.value = false; }} />}{dialog}</div>;
}
