import { computed, effect, signal } from '@preact/signals';
import { branches, look, play, roll } from './engine';
import { hqPercent, recipes } from './data';
import type { Branch, Condition, Info, Look, Move, Outcome, Setup, State } from './types';

export interface Ply { action: string; success: boolean; condition: Condition; after: State; outcome: Outcome; rate: number }
export type Mark = [action: string, success: 0 | 1, condition: Condition];

/** 做完时值多少，和引擎里各档的价值同一套算法：最高档是 1 */
export function finalWorth(setup: Setup, info: Info, st: State, outcome: Outcome): number {
  if (outcome !== 'Completed') return 0;
  if (st.quality >= info.goal) return 1;
  const r = recipes.value.get(setup.recipe), [low, mid, high] = info.tiers;
  if (r?.collectable || high > 0) {
    if (r?.percentTiers && !r.requiredQuality) {
      if (st.quality < high) return st.quality >= mid ? 0.3 : st.quality >= low ? 0.1 : 0;
      const pct = (q: number) => Math.floor(Math.floor(q / 10) * 100 / Math.max(1, Math.floor(info.maxQuality / 10)));
      const a = pct(high + 9), b = pct(st.quality);
      return b >= 100 ? 1 : (700 + Math.floor(300 * Math.max(0, b - a) / Math.max(1, 100 - a))) / 1000;
    }
    return st.quality >= mid ? (r?.worth[0] || 35) / 100 : st.quality >= low ? (r?.worth[1] || 15) / 100 : 0;
  }
  return 0.5 + 0.5 * hqPercent(st.quality, info.maxQuality) / 100;
}

export type Grade = 'best' | 'fine' | 'slack' | 'error' | 'blunder';
/** 一步丢掉的期望，百分点。引擎自己有一两个百分点的误差，差得这么近的算同样好 */
export const gradeOf = (loss: number): Grade => loss < 0.004 ? 'best' : loss < 0.02 ? 'fine' : loss < 0.05 ? 'slack' : loss < 0.12 ? 'error' : 'blunder';
export const gradeName: Record<Grade, string> = { best: '最佳', fine: '够好', slack: '缓手', error: '失误', blunder: '大失误' };

export interface Review { before: number; chosen: number; loss: number; luck: number; after: number; grade: Grade; best: string }

/** 一局制作：起点加上每一步，局面全部由引擎推演。实时求解和操练台共用 */
export class Session {
  setup = signal<Setup | null>(null);
  info = signal<Info | null>(null);
  start = signal<State | null>(null);
  plies = signal<Ply[]>([]);
  /** 第 i 步之前的局面分析 */
  looks = signal<Map<number, Look>>(new Map());
  branches = signal<Branch[]>([]);
  /** 正在看第几步之前的局面；null 是最新 */
  cursor = signal<number | null>(null);
  busy = signal(false);
  error = signal('');
  private epoch = 0;

  length = computed(() => this.plies.value.length);
  at = computed(() => this.cursor.value ?? this.plies.value.length);
  state = computed(() => this.stateAt(this.at.value));
  latest = computed(() => this.stateAt(this.plies.value.length));
  outcome = computed<Outcome>(() => this.plies.value.at(-1)?.outcome ?? 'InProgress');
  over = computed(() => this.outcome.value !== 'InProgress');
  now = computed(() => this.looks.value.get(this.at.value));
  current = computed(() => this.looks.value.get(this.plies.value.length));

  constructor(key: string, private wantBranches: boolean) {
    const old = localStorage.getItem('sc.' + key);
    if (old) try {
      const x = JSON.parse(old);
      if (x?.setup && x.start && Array.isArray(x.marks)) this.restoring = x;
    } catch { /* 当作没有 */ }
    effect(() => {
      const s = this.setup.value, st = this.start.value, info = this.info.value;
      if (s && st && info) try { localStorage.setItem('sc.' + key, JSON.stringify({ setup: s, info, start: st, marks: this.marks(), seed: this.seed.value })); } catch { /* 存不下就不存 */ }
    });
  }
  seed = signal(1);
  private restoring?: { setup: Setup; info: Info; start: State; marks: Mark[]; seed?: number };
  /** 接着上次没做完的 */
  async resume() {
    const x = this.restoring; this.restoring = undefined;
    if (x) { this.seed.value = x.seed ?? 1; await this.replay(x.setup, x.info, x.start, x.marks); }
  }

  stateAt = (i: number) => i === 0 ? this.start.value : this.plies.value[i - 1]?.after ?? null;
  marks = (): Mark[] => this.plies.value.map(p => [p.action, p.success ? 1 : 0, p.condition]);

  begin(setup: Setup, info: Info, start?: State) {
    this.epoch++;
    this.setup.value = setup; this.info.value = info; this.start.value = start ?? info.start; this.plies.value = []; this.looks.value = new Map(); this.branches.value = []; this.cursor.value = null; this.error.value = '';
    void this.think();
  }
  clear() { this.epoch++; this.setup.value = this.info.value = this.start.value = null; this.plies.value = []; this.looks.value = new Map(); this.branches.value = []; this.cursor.value = null; }

  /** 从头推演一串记录；中途有一步用不出来就停在那里。返回认了几步 */
  async replay(setup: Setup, info: Info, start: State, marks: Mark[]) {
    const mine = ++this.epoch, plies: Ply[] = [];
    let st = start;
    this.busy.value = true;
    try {
      for (const [action, ok, condition] of marks) {
        const m = await play(setup, st, action, !!ok, condition).catch(() => null);
        if (mine !== this.epoch) return plies.length;
        if (!m) break;
        plies.push(plyOf(action, m)); st = m.state;
      }
    } finally { if (mine === this.epoch) this.busy.value = false; }
    this.setup.value = setup; this.info.value = info; this.start.value = start; this.plies.value = plies; this.looks.value = new Map(); this.branches.value = []; this.cursor.value = null; this.error.value = '';
    void this.think();
    return plies.length;
  }

  /** 用一个技能。dice 给两个随机数时由引擎抽，否则按告诉它的成败和球色 */
  async play(action: string, how: { success: boolean; condition: Condition } | { dice: [number, number] }): Promise<Ply | null> {
    const s = this.setup.value, st = this.latest.value;
    if (!s || !st || this.busy.value || this.over.value) return null;
    this.busy.value = true;
    const mine = this.epoch;
    try {
      const m = 'dice' in how ? await roll(s, st, action, how.dice) : await play(s, st, action, how.success, how.condition);
      if (mine !== this.epoch) return null;
      const p = plyOf(action, m);
      this.plies.value = [...this.plies.value, p]; this.cursor.value = null; this.branches.value = []; this.error.value = '';
      void this.think();
      return p;
    } catch (e) { this.error.value = (e as Error).message; return null; }
    finally { this.busy.value = false; }
  }

  /** 退回到第 n 步之前 */
  back(n = this.plies.value.length - 1) {
    if (n < 0) return;
    this.epoch++; this.busy.value = false;
    this.plies.value = this.plies.value.slice(0, n);
    this.looks.value = new Map([...this.looks.value].filter(([i]) => i <= n));
    this.branches.value = []; this.cursor.value = null; this.error.value = '';
    void this.think();
  }

  /** 改掉已经记下的一步，后面的照旧重推 */
  async amend(i: number, mark: Mark) {
    const marks = this.marks(); marks[i] = mark;
    const n = await this.replay(this.setup.value!, this.info.value!, this.start.value!, marks);
    return n === marks.length;
  }

  private thinking = false;
  /** 先算最新的局面，再从头补没算过的 */
  private async think() {
    if (this.thinking) return;
    this.thinking = true;
    try {
      for (;;) {
        const s = this.setup.value, n = this.plies.value.length, done = this.looks.value, mine = this.epoch;
        if (!s) return;
        const over = this.over.value;
        let i = !over && !done.has(n) ? n : -1;
        const latest = done.get(n);
        if (i < 0 && this.wantBranches && !over && latest && latest.best !== 'None' && !this.branches.value.length) {
          const b = await branches(s, this.latest.value!, latest.best);
          if (mine === this.epoch && n === this.plies.value.length) this.branches.value = b;
          if (b.length) continue;
        }
        for (let k = 0; k < n && i < 0; k++) if (!done.has(k)) i = k;
        if (i < 0) return;
        const l = await look(s, this.stateAt(i)!);
        // 引擎只在“最终确认”马上用得上时才给它估值，其余时候给的 0 不是真的
        l.evals = l.evals.filter(e => e.action !== 'FinalAppraisal' || e.worth > 0);
        if (mine === this.epoch) this.looks.value = new Map(this.looks.value).set(i, l);
      }
    } catch (e) { this.error.value = (e as Error).message; }
    finally { this.thinking = false; }
  }

  worthAt(i: number): number | undefined {
    if (i === this.plies.value.length && this.over.value) return finalWorth(this.setup.value!, this.info.value!, this.latest.value!, this.outcome.value);
    const l = this.looks.value.get(i);
    return l && worthOf(l);
  }

  /** 第 i 步选得怎样、运气怎样。用同一把尺子：选择的损失 = 最好的期望 − 选的期望；运气 = 揭晓后的期望 − 选的期望 */
  review = computed<(Review | undefined)[]>(() => this.plies.value.map((p, i) => {
    const l = this.looks.value.get(i), after = this.worthAt(i + 1);
    const e = l?.evals.find(x => x.action === p.action);
    if (!l || after === undefined) return undefined;
    // 不推进回合的技能没有随机，用完之后值多少就是它值多少
    const chosen = e?.worth ?? after;
    const before = worthOf(l), loss = p.action === l.best ? 0 : Math.max(0, before - chosen);
    return { before, chosen, loss, luck: after - chosen, after, grade: gradeOf(loss), best: l.best };
  }));
}
export const worthOf = (l: Look) => l.evals.find(e => e.action === l.best)?.worth ?? 0;
const plyOf = (action: string, m: Move): Ply => ({ action, success: m.success, condition: m.state.condition, after: m.state, outcome: m.outcome, rate: m.successRate });

/** 同一个种子、同一步，骰子总是一样：重来时比的是选择，不是运气 */
export function dice(seed: number, step: number): [number, number] {
  let a = (Math.imul(seed, 0x9e3779b1) ^ Math.imul(step + 1, 0x85ebca6b)) >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  next();
  return [next(), next()];
}
