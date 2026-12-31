import { signal } from '@preact/signals';
import type { Branch, HqPlan, Info, Knob, Look, MacroNews, MacroRange, MacroReply, MeldSet, Wear, Move, NeedNews, NeedPart, NeedReply, Put, Setup, Stat, State, Trial } from './types';

declare const __ENGINE__: string;
/** 0～1 的下载进度；1 表示可以用了 */
export const loading = signal(0);
export const failed = signal('');

const files = ['rlvl.tsv', 'level_adjust.tsv', 'recipes.tsv', 'items.tsv', 'missions.tsv', 'consumables.tsv', 'gear.tsv', 'nq.tsv', 'materia_level.tsv', 'materia.tsv', 'actions.tsv', 'action_ids.tsv', 'action_icons.tsv', 'suite.tsv', 'condition_odds.tsv', 'expert.net'];
let data: Promise<Record<string, ArrayBuffer>> | undefined;
/** 数据只下载一次，两个 Worker 和配方搜索共用 */
export const load = () => data ??= (async () => {
  const out: Record<string, ArrayBuffer> = {};
  let done = 0;
  await Promise.all(files.map(async f => {
    const r = await fetch(new URL(`./data/${f}?v=${__ENGINE__}`, document.baseURI));
    if (!r.ok) throw new Error(`${f} 下载失败（${r.status}）`);
    out[f] = await r.arrayBuffer();
    loading.value = Math.max(loading.value, ++done / files.length * 0.5);
  }));
  return out;
})();

export class Cancelled extends Error {}
/** 引擎垮了，多半是设备内存不够。已经关掉，下次用时重开 */
export class Crashed extends Error {}

class Thread {
  private worker?: Worker;
  private ready?: Promise<void>;
  private id = 0;
  private waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void; progress?: (p: any) => void }>();
  constructor(private main: boolean) {}

  start() {
    return this.ready ??= (async () => {
      const d = await load();
      const w = this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = ({ data: m }) => {
        const x = this.waiting.get(m.id);
        if (!x) return;
        if (m.progress !== undefined) { x.progress?.(m.progress); return; }
        this.waiting.delete(m.id);
        if (m.dead) { console.warn(m.error); this.stop(); x.no(new Crashed('设备内存不够，算不下去了。关掉几个别的网页再试。')); return; }
        if (m.error) x.no(new Error(m.error)); else x.ok(m.value);
      };
      w.onerror = e => { const err = new Error(e.message || '求解引擎没能启动'); for (const x of this.waiting.values()) x.no(err); this.waiting.clear(); };
      await this.send('start', [new URL(`./engine/${__ENGINE__}/dotnet.js`, document.baseURI).href, d]);
      if (this.main) loading.value = 1;
    })().catch(e => {
      // 清掉才能重试，不然以后每次都拿到同一个失败
      this.worker?.terminate(); this.worker = this.ready = undefined;
      throw e instanceof Cancelled || this.main ? e : new Error('求解引擎没下载下来。可能是网页刚更新过，刷新一下就好，配置都会保留。');
    });
  }

  private send(f: string, a: unknown[], progress?: (p: any) => void) {
    return new Promise<any>((ok, no) => { const id = ++this.id; this.waiting.set(id, { ok, no, progress }); this.worker!.postMessage({ id, f, a }); });
  }

  async call(f: string, a: unknown[], progress?: (p: any) => void) { await this.start(); return this.send(f, a, progress); }

  /** 长时间的计算停不下来，只能关掉整个 Worker，下次用时重开 */
  stop() {
    this.worker?.terminate();
    this.worker = this.ready = undefined;
    for (const x of this.waiting.values()) x.no(new Cancelled('已取消'));
    this.waiting.clear();
  }
}

/** 一个管每步的求解，另一个管算宏和重复试验，互不耽误 */
const quick = new Thread(true), slow = new Thread(false);
/** 网页刚更新时，浏览器可能还拿着旧文件：先自己刷新一次，还不行再告诉用户 */
export const boot = () => quick.start().then(() => sessionStorage.removeItem('retried'), e => {
  if (!sessionStorage.getItem('retried')) { sessionStorage.setItem('retried', '1'); location.reload(); return; }
  failed.value = e.message;
});
export const stopSlow = () => slow.stop();

/** 有哪些求解参数可以调 */
export const knobs = (): Promise<Knob[]> => quick.call('Knobs', []);
/** 这条宏在多大的属性范围里照样能用；做不完时是空的 */
export const range = (s: Setup, actions: string[], guard: boolean, food: string, potion: string): Promise<MacroRange | null> => quick.call('Range', [s, actions, guard, food, potion]);
/** 三项都够到每条线的最省配装；banned 是不想用的魔晶石 */
export const wear = (job: number): Promise<Wear[]> => quick.call('Wear', [job]);
export const melds = (job: number, level: number, lines: Stat[], banned: number[], worn: Put[]): Promise<MeldSet[]> => slow.call('Melds', [job, level, lines.map(({ craftsmanship, control, cp }) => ({ craftsmanship, control, cp })), banned, worn]);
export const describe = (s: Setup): Promise<Info> => quick.call('Describe', [s]);
export const look = (s: Setup, st: State): Promise<Look> => quick.call('Look', [s, st]);
export const branches = (s: Setup, st: State, a: string): Promise<Branch[]> => quick.call('Branches', [s, st, a]);
export const play = (s: Setup, st: State, a: string, success: boolean, next: string): Promise<Move> => quick.call('Play', [s, st, a, success, next, -1, -1]);
export const roll = (s: Setup, st: State, a: string, dice: [number, number]): Promise<Move> => quick.call('Play', [s, st, a, true, 'Normal', ...dice]);
export const macro = (s: Setup, width: number, most: number, guard: boolean, progress?: (p: MacroNews) => void): Promise<MacroReply> => slow.call('Macro', [s, width, most, guard], progress);
/** 不降品质，找步数更少的；没有就返回空的 */
export const shorter = (s: Setup, actions: string[], width: number, guard: boolean, progress?: (p: MacroNews) => void): Promise<MacroReply> => slow.call('Shorten', [s, actions, width, guard], progress);
export const worst = (s: Setup, actions: string[]): Promise<number> => quick.call('Worst', [s, actions]);
/** 初期品质至少要 need 时，最少放哪几个 HQ 素材 */
export const hq = (s: Setup, need: number): Promise<HqPlan> => quick.call('Hq', [s, need]);
/** 反推属性要打很多局，分给几个线程同时算，最多用一半，给别的程序留着；算完就关掉。每个线程各有一份引擎，内存小的设备少开几个 */
const roomy = ((navigator as { deviceMemory?: number }).deviceMemory ?? 4) >= 8 && !matchMedia('(pointer: coarse)').matches;
const helpers = Array.from({ length: Math.min(roomy ? 5 : 2, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2))) }, () => new Thread(false));
const idle = [...helpers], queue: ((t: Thread) => void)[] = [];
let round = 0;
export function stopNeeds() { round++; queue.length = 0; idle.splice(0, idle.length, ...helpers); helpers.forEach(t => t.stop()); }
export async function need(s: Setup, want: number, part: NeedPart, panel: Stat, food: string, potion: string, progress?: (n: NeedNews) => void): Promise<NeedReply> {
  const mine = round, t = idle.shift() ?? await new Promise<Thread>(ok => queue.push(ok));
  try { return await t.call('Need', [s, want, part, panel, food, potion], progress); }
  finally { if (mine === round) { const next = queue.shift(); if (next) next(t); else idle.push(t); } }
}
/** 分几批做，好显示进度、也能中途取消 */
export async function trial(s: Setup, actions: string[] | null, from: State | null, runs: number, batch: number, progress?: (t: Trial) => void): Promise<Trial> {
  let sum: Trial | undefined;
  for (let i = 0; i * batch < runs; i++) {
    const t: Trial = await slow.call('Try', [s, actions ?? '', from ?? '', batch, i + 1]);
    sum = sum ? merge(sum, t) : t;
    progress?.(sum);
  }
  return sum!;
}
function merge(a: Trial, b: Trial): Trial {
  const runs = a.runs + b.runs, made = a.made + b.made;
  const over = (x: number, n: number, y: number, m: number, all: number) => all ? (x * n + y * m) / all : 0;
  return {
    runs, made, reached: a.reached + b.reached, broken: a.broken + b.broken, stuck: a.stuck + b.stuck, worst: !a.made ? b.worst : !b.made ? a.worst : Math.min(a.worst, b.worst),
    quality: over(a.quality, a.made, b.quality, b.made, made), hqPercent: over(a.hqPercent, a.made, b.hqPercent, b.made, made),
    steps: over(a.steps, a.runs, b.steps, b.runs, runs), seconds: over(a.seconds, a.runs, b.seconds, b.runs, runs), spread: a.spread.map((x, i) => x + b.spread[i]),
  };
}
