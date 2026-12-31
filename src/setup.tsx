import { signal, useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { foods, foodText, knownOdds, levels, recipeLevels, search, topLevel, type Recipe } from './data';
import { conditions, groups, jobs, skills } from './skills';
import { Needs } from './needs';
import { Knobs } from './knobs';
import * as S from './store';
import { Choice, Icon, Num, Orb, Switch, cx } from './ui';

const kindOf = (r: Recipe) => r.expert ? '高难' : r.specialistOnly ? '专家' : r.mission ? '宇宙探索' : r.collectable ? '收藏品' : '';
const lvText = (r: { level: number; stars: number }) => `${r.level} 级${'★'.repeat(r.stars)}`;

const text = signal(''), job = signal('-1'), kind = signal('all');
function RecipePicker() {
  const at = useSignal(-1), now = S.recipe.value;
  const found = search(text.value, { job: +job.value, kind: kind.value });
  // 没在搜的时候，正在用的配方排第一个
  const list = !text.value && now && found.length ? [now, ...found.filter(r => r.id !== now.id)] : found;
  useEffect(() => { document.getElementById('r-' + list[at.value]?.id)?.scrollIntoView({ block: 'nearest' }); }, [at.value]);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at.value = Math.max(0, Math.min(list.length - 1, at.value + (e.key === 'ArrowDown' ? 1 : -1))); }
    else if (e.key === 'Enter' && list[Math.max(0, at.value)]) { e.preventDefault(); S.pick(list[Math.max(0, at.value)].id); }
    else if (e.key === 'Escape') { text.value = ''; at.value = -1; }
  };
  const re = (f: () => void) => { f(); at.value = -1; };
  return <div class="picker">
    <label class="field" for="recipe"><span>配方名或编号</span><input id="recipe" role="combobox" aria-expanded="true" aria-controls="recipe-list" aria-autocomplete="list" aria-activedescendant={list[at.value] ? 'r-' + list[at.value].id : undefined}
      autocomplete="off" placeholder="搜配方" value={text.value} onInput={e => re(() => { text.value = e.currentTarget.value; })} onKeyDown={key} /></label>
    <div class="row2">
      <select id="recipe-job" aria-label="职业" value={job.value} onChange={e => re(() => { job.value = e.currentTarget.value; })}><option value="-1">全部职业</option>{jobs.map((j, i) => <option key={j} value={i}>{j}</option>)}</select>
      <select id="recipe-kind" aria-label="类型" value={kind.value} onChange={e => re(() => { kind.value = e.currentTarget.value; })}><option value="all">全部类型</option><option value="normal">普通</option><option value="expert">高难</option><option value="collect">收藏品</option><option value="space">宇宙探索</option></select>
    </div>
    <ul id="recipe-list" role="listbox" aria-label="配方">{list.map((r, i) =>
      <li key={r.id} id={'r-' + r.id} role="option" aria-selected={r.id === S.recipeId.value} class={cx(i === at.value && 'at')} onClick={() => S.pick(r.id)}>
        <b>{r.name}</b><span>{jobs[r.job]} {lvText(r)}{kindOf(r) && ` ${kindOf(r)}`}</span></li>)}
      {!list.length && <li class="empty">没找到。换个词，或者用“自定义”直接填数值。</li>}</ul>
  </div>;
}

function Facts() {
  const i = S.info.value;
  if (!i) return S.problem.value ? <p class="note bad" role="alert">{S.problem.value}</p> : <p class="note">正在读配方…</p>;
  const odds = i.odds.map((p, k) => [conditions[k], p] as const).filter(x => x[1] > 0);
  return <div class="facts">
    <dl><div><dt>难度</dt><dd>{i.maxProgress}</dd></div><div><dt>品质</dt><dd>{i.maxQuality}</dd></div><div><dt>耐久</dt><dd>{i.maxDurability}</dd></div>{i.goal > 0 && i.goal < i.maxQuality && <div><dt>目标</dt><dd>{i.goal}</dd></div>}</dl>
    <div class="oddsbar" aria-hidden="true">{odds.map(([c, p]) => <i key={c.id} class={`c-${c.id}`} style={{ flexGrow: p }} />)}</div>
    <ul class="odds" aria-label="会出现的球色">{odds.map(([c, p]) => <li key={c.id} title={c.effect}><Orb c={c.id} size={12} />{c.name} {Math.round(p * 100)}%</li>)}</ul>
    {i.problems.map(p => <p key={p} class="note bad">{p}</p>)}
  </div>;
}

function CustomForm() {
  const c = S.custom.value!;
  const set = (x: Partial<typeof c>) => { S.custom.value = { ...c, ...x }; };
  const flag = (n: number) => (c.conditions >> n & 1) === 1;
  const known = !c.expert || c.conditions === 15 || knownOdds.value.has(c.conditions);
  const odds = c.odds ?? (c.conditions === 15 ? undefined : knownOdds.value.get(c.conditions));
  const toggle = (n: number) => {
    // 普通配方加上安定这类球色就成了高难：高难不出最高品质和低品质
    const flags = c.conditions === 15 && n > 3 ? 3 | 1 << n : c.conditions ^ 1 << n, table = knownOdds.value.get(flags);
    // 查得到的组合用采样来的概率，查不到就先平均分，让用户自己改
    const on = conditions.map((_, k) => k > 0 && (flags >> k & 1) === 1), left = on.filter(Boolean).length;
    set({ conditions: flags | 1, expert: (flags | 1) !== 15, odds: (flags | 1) === 15 || table ? undefined : on.map((v, k) => k === 0 ? Math.max(10, 100 - left * 12) : v ? 12 : 0) });
  };
  // 难度系数跟着等级走：取同级配方里最常见的一行
  const same = recipeLevels.value.filter(l => l.level === c.level);
  return <div class="custom">
    <div class="row2">
      <label class="field" for="c-job"><span>职业</span><select id="c-job" value={S.customJob.value} onChange={e => { S.customJob.value = +e.currentTarget.value; }}>{jobs.map((j, i) => <option key={j} value={i}>{j}</option>)}</select></label>
      <Num id="c-level" label="配方等级" value={c.level} min={1} max={topLevel.value} onChange={level => { const l = recipeLevels.value.filter(x => x.level === level).at(-1); set({ level, ...(l && { progressDiv: l.progressDiv, qualityDiv: l.qualityDiv, progressMod: l.progressMod, qualityMod: l.qualityMod }) }); }} />
    </div>
    <div class="row3"><Num id="c-dif" label="难度" value={c.difficulty} min={1} onChange={difficulty => set({ difficulty })} /><Num id="c-q" label="品质" value={c.quality} onChange={quality => set({ quality })} /><Num id="c-dur" label="耐久" value={c.durability} min={5} max={200} onChange={durability => set({ durability })} /></div>
    <div class="row3"><Num id="c-req" label="必要品质" value={c.requiredQuality} onChange={requiredQuality => set({ requiredQuality })} /><Num id="c-steady" label="宇宙稳手" value={c.steadyHand} max={5} onChange={steadyHand => set({ steadyHand })} /><Num id="c-miracle" label="奇迹之材" value={c.materialMiracle} max={3} onChange={materialMiracle => set({ materialMiracle })} /></div>
    <div class="row3">{['一档', '二档', '三档'].map((n, k) => <Num key={n} id={'c-t' + k} label={'收藏' + n} value={c.tiers[k]} onChange={v => set({ tiers: c.tiers.map((x, j) => j === k ? v : x) })} />)}</div>
    <fieldset class="flags"><legend>会出现的球色</legend>{conditions.map((x, n) => n > 0 && <label key={x.id}><input type="checkbox" checked={flag(n)} onChange={() => toggle(n)} /><Orb c={x.id} size={12} />{x.name}</label>)}</fieldset>
    {c.expert && c.conditions !== 15 && <details class="sub"><summary>球色概率{known ? '' : '（这种组合没有数据，请核对）'}</summary><div class="row3">{conditions.map((x, n) => flag(n) && <Num key={x.id} id={'c-o' + n} label={x.name + ' %'} value={Math.round(odds?.[n] ?? 0)} max={100} onChange={v => set({ odds: conditions.map((_, k) => k === n ? v : odds?.[k] ?? 0) })} />)}</div></details>}
    <details class="sub"><summary>难度系数（{c.progressDiv} / {c.qualityDiv}）</summary><p class="note">同级配方里共有 {same.length} 种，按最高的一档填好了。想要准，找一个同类配方点“改成自定义”，系数会带过来。</p>
      <div class="row2"><Num id="c-pd" label="难度除数" value={c.progressDiv} min={1} max={400} onChange={progressDiv => set({ progressDiv })} /><Num id="c-qd" label="品质除数" value={c.qualityDiv} min={1} max={400} onChange={qualityDiv => set({ qualityDiv })} /><Num id="c-pm" label="难度修正 %" value={c.progressMod} min={1} max={200} onChange={progressMod => set({ progressMod })} /><Num id="c-qm" label="品质修正 %" value={c.qualityMod} min={1} max={200} onChange={qualityMod => set({ qualityMod })} /></div></details>
    <Switch id="c-hq" label="能出 HQ" on={c.canHq} onChange={canHq => set({ canHq })} />
  </div>;
}

function Character() {
  const p = S.panel.value, t = S.total.value, all = [...foods.value.values()].sort((a, b) => b.ilvl - a.ilvl || +b.hq - +a.hq);
  const eaten = t.craftsmanship !== p.craftsmanship || t.control !== p.control || t.cp !== p.cp;
  const lv = levels.value[p.level - 1];
  const b = S.specialistBonus;
  const specialist = (on: boolean) => S.setPanel({ specialist: on, craftsmanship: p.craftsmanship + (on ? b.craftsmanship : -b.craftsmanship), control: p.control + (on ? b.control : -b.control), cp: p.cp + (on ? b.cp : -b.cp) });
  const select = (id: string, label: string, sig: typeof S.food, potion: boolean) => <label class="field" for={id}><span>{label}</span>
    <select id={id} value={sig.value} onChange={e => { sig.value = e.currentTarget.value; }}><option value="">不用</option>{all.filter(f => f.potion === potion).map(f => <option key={f.key} value={f.key}>{f.name}　{foodText(f)}</option>)}</select></label>;
  return <section class="panel who"><h2>{jobs[S.job.value]}<small>{S.samePanel.value ? '全部职业共用' : '这个职业单独一套'}</small></h2>
    <div class={cx('row3 stats', p.specialist && 'boost')}><i class="ants" aria-hidden="true"><span>已含专家加成</span></i><Num id="craft" plus={p.specialist ? b.craftsmanship : 0} label="作业精度" value={p.craftsmanship} min={1} max={20000} onChange={craftsmanship => S.setPanel({ craftsmanship })} /><Num id="control" plus={p.specialist ? b.control : 0} label="加工精度" value={p.control} min={1} max={20000} onChange={control => S.setPanel({ control })} /><Num id="cp" plus={p.specialist ? b.cp : 0} label="制作力" value={p.cp} min={1} max={2000} onChange={cp => S.setPanel({ cp })} /></div>
    <p class="note">填不吃食药时面板上的数，可以写算式，比如 649+15。</p>
    <div class="row2">{select('food', '食物', S.food, false)}{select('potion', '药品', S.potion, true)}</div>
    {eaten && <p class="total">吃完是 <b>{t.craftsmanship}</b> / <b>{t.control}</b> / <b>{t.cp}</b></p>}
    <div class="level"><label for="level">等级</label><input id="level" type="range" min="1" max={topLevel.value} value={p.level} onInput={e => S.setPanel({ level: +e.currentTarget.value })} /><output for="level">{p.level}</output></div>
    {lv && p.level < topLevel.value && <button class="btn small" onClick={() => S.setPanel({ craftsmanship: lv[0], control: lv[1], cp: lv[2], specialist: false })}>按 {p.level} 级普通装备填：{lv.join(' / ')}</button>}
    <Switch id="specialist" label="专家" note={p.specialist ? '上面填的数已经含专家的 20 / 20 / 15，不会再另加' : '打开后，上面的数会加上 20 / 20 / 15'} on={p.specialist} onChange={specialist} />
    <Switch id="manipulation" label="学会了掌握" on={p.manipulation} onChange={manipulation => S.setPanel({ manipulation })} />
    <Switch id="enhanced" label="主手让高品质变成 1.75 倍" on={p.enhancedGood} onChange={enhancedGood => S.setPanel({ enhancedGood })} />
    {!S.samePanel.value && <button class="btn small" onClick={S.copyPanel}>让全部职业都用这一套</button>}
    <Goal />
  </section>;
}

function SkillFilter() {
  const p = S.panel.value, off = new Set(S.banned.value);
  const why = (s: typeof skills[number]) => s.gone ? '这个版本没有' : s.kind === 'mission' ? '' : p.level < s.level ? `${s.level} 级才学会` : s.kind === 'specialist' && !p.specialist ? '专家才能用' : s.id === 'Manipulation' && !p.manipulation ? '没学' : '';
  const toggle = (id: string) => { S.banned.value = off.has(id) ? S.banned.value.filter(x => x !== id) : [...S.banned.value, id]; };
  return <section class="panel wide"><h2>可以用的技能<small>{off.size ? `不用 ${off.size} 个` : '不想用的取消勾选'}</small></h2>
    <div class="filter">{groups.flatMap(g => skills.filter(s => s.group === g && s.id !== 'BasicSynthesis')).map(s => {
      const lock = why(s);
      return <label key={s.id} class={cx((lock || off.has(s.id)) && 'off')} for={'k-' + s.id}><input id={'k-' + s.id} type="checkbox" checked={!lock && !off.has(s.id)} disabled={!!lock} onChange={() => toggle(s.id)} /><Icon id={s.id} size={28} /><span>{s.name}{lock && <small>{lock}</small>}</span></label>;
    })}</div>
    <div class="acts"><button class="btn small" onClick={() => { S.banned.value = [...new Set([...S.banned.value, 'HastyTouch', 'DaringTouch', 'RapidSynthesis'])]; }}>不赌成功率</button>{off.size > 0 && <button class="btn small" onClick={() => { S.banned.value = []; }}>全部恢复</button>}</div>
  </section>;
}

function Goal() {
  const i = S.info.value, r = S.recipe.value;
  const full = r && i && !S.useCustom.value ? i.fullHq : 0;
  return <div class="goal"><h2>目标和初期品质</h2>
    <div class="row2"><Num id="target" label="想要的品质" value={S.target.value} max={i?.maxQuality ?? 99999} hint={`0 是按配方${i ? `（${i.goal}）` : ''}`} onChange={v => { S.target.value = v; }} />
      <Num id="initial" label="初期品质" value={S.initialQuality.value} max={i?.maxQuality ?? 99999} hint="HQ 素材带来的" onChange={v => { S.initialQuality.value = v; }} /></div>
    <div class="acts">{full > 0 && <button class="btn small" onClick={() => { S.initialQuality.value = full; }}>素材全用 HQ：{full}</button>}
      {i && i.tiers.some(q => q > 0) && i.tiers.map((q, k) => q > 0 && <button key={k} class="btn small" onClick={() => { S.target.value = q; }}>收藏价值 {q / 10}</button>)}</div>
    {i && !i.expert && <Num id="good" label="高品质出现率 %" value={Math.round(S.goodChance.value * 100)} max={60} hint="0 是默认。90 级以上实机是 12% 左右：操练台和模拟按 12% 抽，求解都按 18% 算（这样 HQ 率更稳）。填了就都用填的" onChange={v => { S.goodChance.value = v / 100; }} />}
  </div>;
}

/** 改配方和属性的整页。改动立刻生效，点“取消”全部放回去 */
export function SetupPage() {
  const mode = S.useCustom.value ? 'custom' : 'known', back = useRef<(() => void) | null>(null); back.current ??= S.keep();
  const close = () => { S.configuring.value = false; };
  return <div class="page setup">
    <section class="panel"><h1>配方</h1>
      <Choice name="source" label="配方来源" value={mode} options={[['known', '游戏里的配方'], ['custom', '自定义']]} onChange={v => { if (v === 'custom') S.customize(S.info.value ?? undefined); else S.useCustom.value = false; }} />
      {mode === 'known' ? <><RecipePicker /><Facts /><div class="acts"><button class="btn small" onClick={() => { S.custom.value = null; S.customize(S.info.value ?? undefined); }}>拿它改成自定义</button></div></> : <><CustomForm /><Facts /></>}
    </section>
    <Character /><Needs /><Knobs /><SkillFilter />
    <div class="acts wide end"><button class="btn" onClick={() => { back.current!(); close(); }}>取消</button><button class="btn primary" onClick={close}>用这套</button></div>
  </div>;
}

/** 侧栏里的配方和人物，只看不改 */
export function Summary() {
  const t = S.total.value, p = S.panel.value, i = S.info.value;
  const line = (k: string, v: string | number) => <div><dt>{k}</dt><dd>{v}</dd></div>;
  return <>
    <section><h2>{S.title.value}</h2>{i ? <dl>{line('难度', i.maxProgress)}{line('品质', i.maxQuality)}{line('耐久', i.maxDurability)}</dl> : <p class="note">{S.problem.value || '正在读配方…'}</p>}</section>
    <section><h2>{jobs[S.job.value]} {p.level} 级</h2><dl>{line('作业精度', t.craftsmanship)}{line('加工精度', t.control)}{line('制作力', t.cp)}{line('专家', p.specialist ? '开' : '关')}{S.banned.value.length > 0 && line('不用的技能', S.banned.value.length + ' 个')}{Object.keys(S.tuning.value).length > 0 && line('求解参数', '调过')}</dl></section>
  </>;
}
