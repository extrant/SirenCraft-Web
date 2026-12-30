import { effect, signal, useSignal } from '@preact/signals';
import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import { trial } from './engine';
import { Session, worthOf, type Mark } from './session';
import { cond, conditions, groups, nameOf, skill, skills } from './skills';
import * as S from './store';
import type { Condition, State, Trial } from './types';
import { Buffs, condName, cx, Dialog, EvalBar, Gauges, Icon, Num, Options, Orb, pct, Record, Roll, Switch, Tag, type Row } from './ui';

export const live = new Session('live', true);
/** 这一步用的技能；null 是照建议用的 */
const other = signal<string | null>(null);
/** 会失败的技能，用户点了“失败了” */
const missed = signal(false);
const picking = signal(false), editing = signal(false), linking = signal(false);
const small = signal(false);
const canPip = () => 'documentPictureInPicture' in window;

const blind = () => (live.setup.value?.banned.length ?? 0) > 0;
const used = () => other.value ?? live.current.value?.best ?? 'None';
const infoOf = (id: string) => live.current.value?.skills.find(s => s.action === id);

/** 剩下的每一步都不用再看球色：照引擎的主线按，模拟 400 局全都达标才算 */
const sure = signal<{ at: number; actions: string[]; runs: number } | null>(null);
let checking = '';
effect(() => {
  const l = live.current.value, s = live.setup.value, st = live.latest.value, n = live.plies.value.length;
  if (sure.value && sure.value.at !== n) sure.value = null;
  const line = l?.lines[0];
  if (!l || !s || !st || !line || line.waits || !line.length || line.length < 2 || l.win < 0.97) return;
  const key = JSON.stringify([s, st]);
  if (checking === key) return;
  checking = key;
  trial(s, line.actions, st, 400, 400).then((t: Trial) => { if (checking === key && t.reached === t.runs) sure.value = { at: n, actions: line.actions, runs: t.runs }; }, () => { /* 被别的计算挤掉，下一步再试 */ });
});

async function commit(condition: Condition) {
  const a = used();
  if (a === 'None') return;
  const p = await live.play(a, { success: !missed.value, condition });
  if (p) { other.value = null; missed.value = false; }
}
function undo() { live.back(); other.value = null; missed.value = false; }

/** 用完这个技能之后可能出现的球色。用了别的技能时没有现成的分支表，就列出全部会出现的 */
function choices(): { condition: Condition; next?: string; chance?: number }[] {
  const a = used(), st = live.latest.value, info = live.info.value;
  if (!st || !info) return [];
  if (!other.value && live.branches.value.length) return live.branches.value.filter(b => b.success === !missed.value).map(b => ({ condition: b.condition, next: b.next, chance: b.chance }));
  if (infoOf(a)?.keeps) return [{ condition: st.condition }];
  const sure: Partial<Record<Condition, Condition>> = { Excellent: 'Poor', Poor: 'Normal', GoodOmen: 'Good', Robust: 'Sturdy', ...(info.expert ? {} : { Good: 'Normal' }) };
  const next = sure[st.condition];
  if (next && st.materialMiracleMs <= 0) return [{ condition: next }];
  const odds = info.odds.map((p, i) => [conditions[i].id, p] as const).filter(x => x[1] > 0).map(x => x[0]);
  // 奇迹之材期间出的球色和配方无关
  return (st.materialMiracleMs > 0 || a === 'MaterialMiracle' ? ['Good', 'Centered', 'Sturdy', 'Pliant', 'Malleable', 'Primed'] as Condition[] : odds).map(condition => ({ condition }));
}

function useKeys(target: Window) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (S.mode.value !== 'live' || t.closest?.('input,select,textarea,dialog') || e.ctrlKey || e.metaKey || e.altKey) return;
      const n = '123456789'.indexOf(e.key), list = choices();
      if (n >= 0 && list[n]) { e.preventDefault(); void commit(list[n].condition); }
      else if (e.key === ' ' && list.length === 1 && t.tagName !== 'BUTTON') { e.preventDefault(); void commit(list[0].condition); }
      else if (e.key === 'Backspace') { e.preventDefault(); undo(); }
      else if (e.key === '0' && (infoOf(used())?.success ?? 1) < 1) { e.preventDefault(); missed.value = !missed.value; }
    };
    target.addEventListener('keydown', key); return () => target.removeEventListener('keydown', key);
  }, [target]);
}

/** 该按什么。换一步时轻轻弹一下，字从第一帧起就看得清 */
function Suggest({ size }: { size: number }) {
  const l = live.current.value, a = used();
  return <div class="suggest" aria-live="assertive" aria-atomic="true">{!l ? <p class="wait">正在想…</p> : a === 'None' ? <p class="wait">没有可用的技能了</p> : <h1 key={live.length.value + a} class="pop"><Icon id={a} size={size} />{nameOf(a)}</h1>}</div>;
}
/** 会失败的技能：先说这一下成没成 */
function Hit({ name }: { name: string }) {
  if ((infoOf(used())?.success ?? 1) >= 1) return null;
  const one = (v: boolean, t: string) => <label><input type="radio" name={name} checked={missed.value === v} onChange={() => { missed.value = v; }} /><span>{t}</span></label>;
  return <fieldset class="choice"><legend class="sr">这一下成功了吗</legend>{one(false, '成功了')}{one(true, '失败了')}</fieldset>;
}
function Balls({ mini }: { mini?: boolean }) {
  const list = choices(), only = list.length === 1;
  return <div class={cx('balls', only && 'single', mini && 'mini')}>{list.map((x, i) => <button key={x.condition} disabled={live.busy.value} onClick={() => commit(x.condition)} title={cond.get(x.condition)?.effect}>
    <span class={`strip c-${x.condition}`}>{condName(x.condition)}{!mini && <kbd>{i + 1}</kbd>}</span>
    <span class="next">{x.next && x.next !== 'None' && <><Icon id={x.next} size={mini ? 28 : 44} /><span>{nameOf(x.next)}</span></>}{only && !(x.next && x.next !== 'None') && (infoOf(used())?.keeps ? '用好了，球色不变' : '用好了，必定是它')}</span></button>)}</div>;
}
function Sure({ mini }: { mini?: boolean }) {
  const x = sure.value;
  return x && <div class="sure"><p><b>后面不用看球色了，</b>照着按完就行</p><div class="run">{x.actions.map((a, i) => <span key={i} style={{ '--i': String(i) }}><Icon id={a} size={mini ? 26 : 36} />{!mini && <small>{nameOf(a)}</small>}</span>)}</div>{!mini && <small>剩下 {x.actions.length} 步，模拟 {x.runs} 局全部达标</small>}</div>;
}
const own = () => { other.value = null; missed.value = false; };

/** 浮在游戏上面的小窗 */
function Mini({ win }: { win: Window }) {
  useKeys(win);
  const l = live.current.value, st = live.latest.value, info = live.info.value;
  if (!st || !info) return <p class="note">还没开始。</p>;
  if (live.over.value) return <Ending mini />;
  return <div class="mini-pad"><div class="mini-top"><EvalBar v={l && worthOf(l)} off={blind()} /><div><Tag c={st.condition} k={live.length.value} /><Suggest size={46} /></div></div>
    <Hit name="hit-mini" /><Balls mini /><Sure mini />
    <div class="acts"><button class="btn" disabled={!live.length.value} onClick={undo}>撤销</button>{other.value && <button class="btn" onClick={own}>改回建议的</button>}</div>
    {live.error.value && <p class="note bad" role="alert">{live.error.value}</p>}</div>;
}

function Pad() {
  useKeys(window);
  const l = live.current.value, st = live.latest.value!, info = live.info.value!, a = used(), k = infoOf(a), only = choices().length === 1;
  if (live.over.value) return <section class="panel"><Ending /></section>;
  const cost = k && [k.progress && `进展 +${k.progress}`, k.quality && `品质 +${Math.min(k.quality, info.maxQuality - st.quality)}`, k.durability && `耐久 −${k.durability}`, k.cp && `制作力 −${k.cp}`, k.success < 1 ? `成功率 ${pct(k.success)}` : '必定成功'].filter(Boolean).join('，');
  const tiers = l ? [...l.tiers].reverse().filter((t, n, all) => t.quality > 0 && (n === 0 || n === all.length - 1 || info.tiers.includes(t.quality))) : [];
  // 引擎没练过禁用技能的局，这时估的把握偏高得离谱，干脆不显示
  const odds = l && (blind() ? '禁用了技能，不显示把握' : tiers.length ? '品质 ' + tiers.map(t => `${t.quality} 有 ${pct(t.chance)}`).join('，') : `达标 ${pct(l.chance)}`) + `，还要约 ${Math.round(l.seconds)} 秒`;
  return <>
    <section class="panel say"><p class="say-now">第 {st.step} 步<Tag c={st.condition} big k={live.length.value} />{other.value && <span>你用的是这个</span>}</p><Suggest size={72} />
      <p class="cost">{l && a !== 'None' ? <>{cost}<br /><span>{odds}</span></> : <br />}</p></section>
    <section class="panel vitals"><Gauges st={st} info={info} skill={k} /><Buffs st={st} /></section>
    {(!l || a !== 'None') && <section class="panel grow"><h2 class="ask">{only ? '用完后点这里' : '用完后，点新出现的球色'}<Hit name="hit" /></h2><Balls /><Sure /></section>}
    <div class="acts"><button class="btn" disabled={!live.length.value} onClick={undo}>撤销</button>{other.value ? <button class="btn" onClick={own}>改回建议的</button> : <button class="btn" disabled={!l} onClick={() => { picking.value = true; }}>我用了别的技能</button>}<button class="btn" onClick={() => { editing.value = true; }}>数值对不上</button>
      <span class="push" /><button class="btn to-phone" onClick={() => { linking.value = true; }}>在手机上按</button>{canPip() && !small.value && <button class="btn" onClick={openSmall}>弹出小窗</button>}</div>
    {live.error.value && <p class="note bad" role="alert">{live.error.value}</p>}
  </>;
}

function Ending({ mini }: { mini?: boolean }) {
  const st = live.latest.value!, info = live.info.value!, o = live.outcome.value, good = o === 'Completed' && st.quality >= info.goal;
  return <div class={cx('ending', good && 'good')}><h1>{good ? '制作成功，达到目标' : o === 'Completed' ? '制作成功，没到目标' : o === 'Broken' ? '耐久用完，制作失败' : '品质没达到要求'}</h1><p class="headline"><strong><Roll v={st.quality} from={0} ms={600} /></strong><span>/ {info.maxQuality} 品质，共 {live.length.value} 步</span></p>
    <div class="acts"><button class="btn primary" onClick={() => begin()}>再做一个</button><button class="btn" onClick={undo}>撤销最后一步</button>{!mini && <button class="btn" onClick={() => { void toPractice(); }}>去复盘</button>}</div></div>;
}
let toPractice: () => void | Promise<void> = () => { };
export const onReview = (f: typeof toPractice) => { toPractice = f; };

function begin(start?: State) {
  const s = S.ready.value, i = S.info.value;
  if (!s || !i) return;
  other.value = null; missed.value = false; live.begin(s, i, start);
}

/** 浮在游戏上面的小窗。独占全屏的游戏盖不住，要用无边框窗口 */
async function openSmall() {
  try {
    const w: Window = await (window as any).documentPictureInPicture.requestWindow({ width: 350, height: 560 });
    for (const s of document.querySelectorAll('link[rel=stylesheet],style')) w.document.head.append(s.cloneNode(true));
    w.document.documentElement.lang = 'zh-CN';
    if (document.documentElement.dataset.theme) w.document.documentElement.dataset.theme = document.documentElement.dataset.theme;
    w.document.title = 'SirenCraft';
    w.document.body.className = 'small-window';
    render(<Mini win={w} />, w.document.body);
    small.value = true;
    w.addEventListener('pagehide', () => { render(null, w.document.body); small.value = false; });
  } catch { S.say('浏览器没让打开小窗'); }
}

function PickSkill() {
  const l = live.current.value;
  return <Dialog title="这一步你用了哪个技能" onClose={() => { picking.value = false; }} wide>{groups.map(g => <div key={g} class="pick-group"><h3>{g}</h3><div class="pick">{skills.filter(s => s.group === g).map(s => {
    const k = l?.skills.find(x => x.action === s.id);
    return <button key={s.id} disabled={!k || !!k.error} title={k?.error ?? s.name} onClick={() => { other.value = s.id === l?.best ? null : s.id; missed.value = false; picking.value = false; }}><Icon id={s.id} size={40} /><span>{s.name}</span></button>;
  })}</div></div>)}</Dialog>;
}

const numbers: [keyof State, string, number][] = [['innerQuiet', '内静', 10], ['greatStrides', '阔步', 5], ['innovation', '改革', 6], ['veneration', '崇敬', 6], ['wasteNot', '俭约', 10], ['manipulation', '掌握', 10], ['muscleMemory', '坚信', 7], ['finalAppraisal', '最终确认', 7], ['steadyHand', '宇宙稳手', 5]];
/** 照着游戏界面填当前状态：中途接入，或者按错了对不上时校正 */
function EditState() {
  const base = live.latest.value ?? S.info.value?.start, info = live.setup.value ? live.info.value! : S.info.value!;
  const d = useSignal<State>({ ...base! });
  const set = (x: Partial<State>) => { d.value = { ...d.value, ...x }; };
  const s = live.setup.value ?? S.ready.value!, st = d.value;
  return <Dialog title="照着游戏填现在的状态" onClose={() => { editing.value = false; }} wide>
    <form onSubmit={e => { e.preventDefault(); live.begin(s, info, d.value); other.value = null; missed.value = false; editing.value = false; }}>
      <div class="row4"><Num id="e-p" label="进展" value={st.progress} max={info.maxProgress - 1} onChange={progress => set({ progress })} /><Num id="e-q" label="品质" value={st.quality} max={info.maxQuality} onChange={quality => set({ quality })} /><Num id="e-d" label="耐久" value={st.durability} min={1} max={info.maxDurability} onChange={durability => set({ durability })} /><Num id="e-c" label="制作力" value={st.cp} max={info.maxCp} onChange={cp => set({ cp })} /></div>
      <fieldset class="flags"><legend>现在的球色</legend>{conditions.filter((_, i) => info.odds[i] > 0 || i === 0 || (i === 3 && !info.expert) || conditions[i].id === st.condition).map(c => <label key={c.id}><input type="radio" name="e-cond" checked={st.condition === c.id} onChange={() => set({ condition: c.id })} /><Orb c={c.id} size={12} />{c.name}</label>)}</fieldset>
      <h3>增益还剩几次</h3><div class="row4">{numbers.filter(([k]) => k !== 'steadyHand' || st.steadyHandLeft > 0 || st.steadyHand > 0).map(([k, n, max]) => <Num key={k} id={'e-' + k} label={n} value={st[k] as number} max={max} onChange={v => set({ [k]: v })} />)}</div>
      <h3>看不见但要紧的</h3>
      <div class="switches">
        <Switch id="e-first" label="还没开始（第一步）" on={st.step === 1} onChange={v => set({ step: v ? 1 : 2 })} />
        <Switch id="e-tp" label="工匠的绝技还没用" on={st.trainedPerfectionReady} onChange={v => set({ trainedPerfectionReady: v })} />
        <Switch id="e-tpa" label="绝技生效中" on={st.trainedPerfectionActive} onChange={v => set({ trainedPerfectionActive: v })} />
        <Switch id="e-ex" label="有工匠的良机" on={st.expedience > 0} onChange={v => set({ expedience: v ? 1 : 0 })} />
        {s.specialist && <><Switch id="e-hs" label="专心致志还没用" on={st.heartAndSoulReady} onChange={v => set({ heartAndSoulReady: v })} /><Switch id="e-hsa" label="专心致志生效中" on={st.heartAndSoulActive} onChange={v => set({ heartAndSoulActive: v })} /><Switch id="e-qi" label="快速改革还没用" on={st.quickInnovationLeft > 0} onChange={v => set({ quickInnovationLeft: v ? 1 : 0 })} /></>}
      </div>
      <div class="row4">{s.specialist && <Num id="e-co" label="设计变动剩几次" value={st.carefulObservationLeft} max={3} onChange={v => set({ carefulObservationLeft: v })} />}
        <label class="field" for="e-combo"><span>上一个技能</span><select id="e-combo" value={st.combo} onChange={e => set({ combo: e.currentTarget.value as State['combo'] })}><option value="None">别的</option><option value="BasicTouch">加工</option><option value="StandardTouch">接在加工后的中级加工</option><option value="Observe">观察</option></select></label></div>
      <p class="note">之前的步骤会清掉，从这里重新记。</p>
      <div class="acts"><button class="btn primary">从这里继续</button></div>
    </form></Dialog>;
}

/** 链接里带上配方、人物和已经做的步骤；全在 # 后面，不会发给服务器 */
export function shareLink() {
  const x = { v: 1, r: S.recipeId.value, c: S.useCustom.value ? S.custom.value : undefined, j: S.useCustom.value ? S.customJob.value : undefined, p: S.panel.value, f: S.food.value, o: S.potion.value, b: S.banned.value.length ? S.banned.value : undefined, t: S.target.value || undefined, i: S.initialQuality.value || undefined, g: S.goodChance.value || undefined, s: live.start.value && JSON.stringify(live.start.value) !== JSON.stringify(live.info.value?.start) ? live.start.value : undefined, m: live.start.value ? live.marks().map(([a, k, c]) => [skill.get(a)!.index, k, conditions.findIndex(y => y.id === c)]) : undefined };
  const bytes = new TextEncoder().encode(JSON.stringify(x)); let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return location.href.split('#')[0] + '#s=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
let incoming: { start?: State; marks: Mark[] } | null = null;
export function openLink() {
  const m = /^#s=([\w-]+)$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.href.split('#')[0]);
  try {
    const x = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
    if (x.v !== 1 || typeof x.r !== 'number' || typeof x.p?.cp !== 'number') return;
    S.pick(x.r); S.useCustom.value = !!x.c; if (x.c) { S.custom.value = x.c; S.customJob.value = +x.j || 0; }
    S.panels.value = { ...S.panels.value, any: x.p, [x.c ? +x.j || 0 : 'any']: x.p }; if (!x.c) shared = x.p;
    S.food.value = String(x.f ?? ''); S.potion.value = String(x.o ?? ''); S.banned.value = Array.isArray(x.b) ? x.b.filter((y: unknown) => typeof y === 'string' && skill.has(y)) : [];
    S.target.value = +x.t || 0; S.initialQuality.value = +x.i || 0; S.goodChance.value = +x.g || 0; S.mode.value = 'live';
    if (Array.isArray(x.m)) incoming = { start: x.s, marks: x.m.map(([a, k, c]: number[]) => [skills[a]?.id, k ? 1 : 0, conditions[c]?.id] as Mark).filter((y: Mark) => y[0] && y[2]) };
  } catch { S.say('这个链接不完整，打不开'); }
}
let shared: S.Panel | null = null;
/** 链接里的职业要等配方表读完才知道；接着把已经做的步骤也推演出来 */
effect(() => {
  if (shared && S.recipe.value) { const p = shared; shared = null; S.setPanel(p); return; }
  const s = S.ready.value, i = S.info.value;
  if (!shared && incoming && s && i && JSON.stringify(s) === JSON.stringify(S.setup.value)) { const x = incoming; incoming = null; void live.replay(s, i, x.start ?? i.start, x.marks); }
});

function Link() {
  const url = shareLink(), local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  let svg = '';
  try { const q = qrcode(0, 'L'); q.addData(url); q.make(); svg = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }); } catch { /* 太长，只给链接 */ }
  return <Dialog title="在手机上按" onClose={() => { linking.value = false; }}><p>用手机扫一下，配方、属性和已经做的步骤都会带过去。游戏在电脑上全屏，手机放旁边点球色，两边互不抢焦点。</p>
    {svg ? <div class="qr" dangerouslySetInnerHTML={{ __html: svg }} /> : <p class="note">步骤太多，二维码放不下，请用链接。</p>}
    {local && <p class="note warn">现在是本机地址，手机打不开，要等网页放到网上。</p>}
    <p class="note">扫完以后两边各记各的，不会同步。</p>
    <div class="acts"><button class="btn" onClick={async () => { await navigator.clipboard.writeText(url).then(() => S.say('链接复制好了'), () => S.say('浏览器不让复制')); }}>复制链接</button></div></Dialog>;
}

function EditPly({ i, onClose }: { i: number; onClose: () => void }) {
  const p = live.plies.value[i], act = useSignal(p.action), ok = useSignal(p.success), c = useSignal<Condition>(p.condition), info = live.info.value!;
  const usable = live.looks.value.get(i)?.skills.filter(k => !k.error) ?? [];
  const rate = usable.find(k => k.action === act.value)?.success ?? p.rate;
  return <Dialog title={`改第 ${i + 1} 步`} onClose={onClose}><form onSubmit={async e => { e.preventDefault(); onClose(); if (!await live.amend(i, [act.value, rate < 1 && !ok.value ? 0 : 1, c.value])) S.say('改了以后后面有步骤用不出来，从那里断开了'); }}>
    <label class="field" for="y-act"><span>技能</span><select id="y-act" value={act.value} onChange={e => { act.value = e.currentTarget.value; }}>{usable.map(k => <option key={k.action} value={k.action}>{nameOf(k.action)}</option>)}</select></label>
    {rate < 1 && <Switch id="y-ok" label="成功了" on={ok.value} onChange={v => { ok.value = v; }} />}
    <fieldset class="flags"><legend>之后出现的球色</legend>{conditions.filter((x, k) => info.odds[k] > 0 || x.id === c.value).map(x => <label key={x.id}><input type="radio" name="y-c" checked={c.value === x.id} onChange={() => { c.value = x.id; }} /><Orb c={x.id} size={12} />{x.name}</label>)}</fieldset>
    <div class="acts"><button class="btn primary">改好，重新推演</button><button type="button" class="btn" onClick={() => { onClose(); live.back(i); }}>退回到这一步之前</button></div></form></Dialog>;
}

export function LivePage() {
  const ply = useSignal<number | null>(null), i = S.info.value, st = live.latest.value, info = live.info.value;
  const stale = live.setup.value && S.ready.value && JSON.stringify(live.setup.value) !== JSON.stringify(S.ready.value);
  const l = live.current.value, rs = live.review.value;
  const rows: Row[] = live.plies.value.map((p, k) => ({ action: p.action, condition: live.stateAt(k)!.condition, failed: !p.success, value: rs[k]?.chosen, bad: !!rs[k] && !['best', 'fine'].includes(rs[k]!.grade) }));
  return <div class="page">
    {!live.setup.value || !st || !info ? <section class="panel hero"><h1>边做边问下一步</h1><p>游戏里按一下，这里点一下新出现的球色，马上给出下一步。每个球色下面已经写好接着该按什么，看着就能先按。</p>
      <div class="acts"><button class="btn primary" disabled={!i} onClick={() => begin()}>从头开始</button><button class="btn" disabled={!i} onClick={() => { editing.value = true; }}>已经做到一半了</button></div></section>
      : <>
        {stale && <p class="note warn bar">配方或属性改过了，这一局还按开始时的算。<button class="btn small" onClick={() => begin()}>按新的重来</button></p>}
        <div class="desk"><EvalBar v={live.over.value ? live.worthAt(live.length.value) : l && worthOf(l)} off={blind() && !live.over.value} /><div class="stack"><Pad /></div>
          <div class="stack aside">{!live.over.value && <Options l={l} mine={other.value ?? undefined} rough={blind()} />}
            <section class="panel grow"><h2>制作记录<small>点一步可以改</small></h2><Record rows={rows} follow onPick={k => { ply.value = k; }} />
              <div class="acts split"><button class="btn" onClick={() => begin()}>从头再来</button><button class="btn" onClick={() => live.clear()}>结束这一局</button></div></section></div></div>
      </>}
    {picking.value && <PickSkill />}{editing.value && i && <EditState />}{linking.value && <Link />}{ply.value !== null && live.plies.value[ply.value] && <EditPly key={ply.value} i={ply.value} onClose={() => { ply.value = null; }} />}
  </div>;
}
